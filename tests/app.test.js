const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { createApp } = require('../src/server');

function createTestHarness() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'role-login-test-'));
  const dataFile = path.join(tempDir, 'users.json');
  const { handleRequest } = createApp({ dataFile });

  async function request(reqPath, options = {}) {
    const method = options.method || 'GET';
    const headers = Object.fromEntries(
      Object.entries(options.headers || {}).map(([k, v]) => [k.toLowerCase(), v])
    );
    const payload =
      options.body !== undefined
        ? Buffer.from(
            typeof options.body === 'string'
              ? options.body
              : JSON.stringify(options.body),
            'utf8'
          )
        : null;

    const req = Readable.from(payload ? [payload] : []);
    req.url = reqPath;
    req.method = method;
    req.headers = headers;

    return new Promise((resolve, reject) => {
      const chunks = [];
      let statusCode = 200;
      let resHeaders = {};

      const res = {
        writeHead(code, hdrs = {}) {
          statusCode = code;
          for (const [k, v] of Object.entries(hdrs)) {
            resHeaders[k.toLowerCase()] = v;
          }
        },
        end(chunk) {
          if (chunk) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: statusCode,
            headers: resHeaders,
            text: () => text,
            json: () => JSON.parse(text),
          });
        },
      };

      Promise.resolve(handleRequest(req, res)).catch(reject);
    });
  }

  return {
    request,
    cleanup: () => fs.rmSync(tempDir, { recursive: true, force: true }),
  };
}

function extractCookie(res) {
  const raw = res.headers['set-cookie'];
  return raw ? String(raw).split(';')[0] : '';
}

test('serves login page with expected views and actions', async () => {
  const { request, cleanup } = createTestHarness();
  try {
    const res = await request('/');
    assert.equal(res.status, 200);
    const html = res.text();
    assert.match(html, /Create Account/);
    assert.match(html, /hello admin/);
    assert.match(html, /hello user/);
  } finally {
    cleanup();
  }
});

test('blocks directory traversal on static files', async () => {
  const { request, cleanup } = createTestHarness();
  try {
    const res = await request('/../package.json');
    assert.ok(res.status === 403 || res.status === 404);
  } finally {
    cleanup();
  }
});

test('supports admin login, user creation, role isolation, and logout', async () => {
  const { request, cleanup } = createTestHarness();
  try {
    // Unauthenticated requests are rejected
    const anonMe = await request('/api/me');
    assert.equal(anonMe.status, 401);

    const anonUsers = await request('/api/users');
    assert.equal(anonUsers.status, 401);

    // Register a regular user
    const regRes = await request('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { username: 'alice', password: 'secret' },
    });
    assert.equal(regRes.status, 201);
    const regBody = regRes.json();
    assert.equal(regBody.user.username, 'alice');
    assert.equal(regBody.user.role, 'user');
    assert.equal('hash' in regBody.user, false);

    // Duplicate username or admin username is rejected
    const dupRes = await request('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { username: 'admin', password: 'password123' },
    });
    assert.equal(dupRes.status, 409);

    // Invalid login is rejected
    const badLogin = await request('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { username: 'alice', password: 'wrong' },
    });
    assert.equal(badLogin.status, 401);

    // User login succeeds and cannot access /api/users
    const userLogin = await request('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { username: 'alice', password: 'secret' },
    });
    assert.equal(userLogin.status, 200);
    const userCookie = extractCookie(userLogin);
    const userBody = userLogin.json();
    assert.equal(userBody.user.role, 'user');

    const userListAttempt = await request('/api/users', {
      headers: { Cookie: userCookie },
    });
    assert.equal(userListAttempt.status, 403);

    // Logout invalidates the session
    const logoutRes = await request('/api/logout', {
      method: 'POST',
      headers: { Cookie: userCookie },
    });
    assert.equal(logoutRes.status, 200);

    const afterLogoutMe = await request('/api/me', {
      headers: { Cookie: userCookie },
    });
    assert.equal(afterLogoutMe.status, 401);

    // Admin login sees all users without exposing hashes
    const adminLogin = await request('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { username: 'admin', password: 'admin123' },
    });
    assert.equal(adminLogin.status, 200);
    const adminCookie = extractCookie(adminLogin);
    const adminBody = adminLogin.json();
    assert.equal(adminBody.user.role, 'admin');

    const usersRes = await request('/api/users', {
      headers: { Cookie: adminCookie },
    });
    assert.equal(usersRes.status, 200);
    const usersBody = usersRes.json();
    assert.deepEqual(
      usersBody.users.map((u) => ({ username: u.username, role: u.role })),
      [
        { username: 'admin', role: 'admin' },
        { username: 'alice', role: 'user' },
      ]
    );
    for (const u of usersBody.users) {
      assert.equal('hash' in u, false);
      assert.equal('salt' in u, false);
    }
  } finally {
    cleanup();
  }
});
