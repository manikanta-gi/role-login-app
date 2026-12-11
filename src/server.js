const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { UserStore } = require('./userStore');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const MAX_BODY_BYTES = 16 * 1024;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

function sendJson(res, statusCode, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) {
    return cookies;
  }
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(publicDir, reqPath, res) {
  const safePath = reqPath === '/' ? '/index.html' : reqPath;
  const baseDir = path.resolve(publicDir);
  const resolved = path.resolve(baseDir, `.${safePath}`);
  if (resolved !== baseDir && !resolved.startsWith(`${baseDir}${path.sep}`)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  fs.readFile(resolved, (err, content) => {
    if (err) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    });
    res.end(content);
  });
}

/**
 * Create the HTTP server with isolated user store and session registry.
 */
function createApp(options = {}) {
  const rootDir = path.resolve(__dirname, '..');
  const publicDir = options.publicDir || path.join(rootDir, 'public');
  const dataFile = options.dataFile || path.join(rootDir, 'data', 'users.json');
  const store = new UserStore(dataFile, {
    username: options.adminUsername || process.env.ADMIN_USERNAME,
    password: options.adminPassword || process.env.ADMIN_PASSWORD,
  });

  // Map<sessionId, { userId: string, expiresAt: number }>
  const sessions = new Map();

  function getSessionUser(req) {
    const cookies = parseCookies(req.headers.cookie);
    const sid = cookies.sid;
    if (!sid) return null;
    const entry = sessions.get(sid);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      sessions.delete(sid);
      return null;
    }
    const user = store.findById(entry.userId);
    if (!user) {
      sessions.delete(sid);
      return null;
    }
    return { sid, user };
  }

  async function handleRequest(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;

    if (pathname === '/api/me' && req.method === 'GET') {
      const auth = getSessionUser(req);
      if (!auth) {
        return sendJson(res, 401, { error: 'Not authenticated' });
      }
      return sendJson(res, 200, { user: auth.user });
    }

    if (pathname === '/api/login' && req.method === 'POST') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        const status = err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
        return sendJson(res, status, { error: 'Invalid request body.' });
      }

      const user = store.authenticate(body.username, body.password);
      if (!user) {
        return sendJson(res, 401, { error: 'Invalid username or password.' });
      }

      const sid = crypto.randomBytes(32).toString('hex');
      sessions.set(sid, { userId: user.id, expiresAt: Date.now() + SESSION_TTL_MS });

      return sendJson(
        res,
        200,
        { user },
        {
          'Set-Cookie': `sid=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_MS / 1000}`,
        }
      );
    }

    if (pathname === '/api/register' && req.method === 'POST') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        const status = err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
        return sendJson(res, status, { error: 'Invalid request body.' });
      }

      const result = store.createUser(body.username, body.password);
      if (result.error) {
        return sendJson(res, result.status, { error: result.error });
      }
      return sendJson(res, 201, {
        message: 'Account created! Please sign in.',
        user: result.user,
      });
    }

    if (pathname === '/api/logout' && req.method === 'POST') {
      const auth = getSessionUser(req);
      if (auth) {
        sessions.delete(auth.sid);
      }
      return sendJson(
        res,
        200,
        { ok: true },
        { 'Set-Cookie': 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' }
      );
    }

    if (pathname === '/api/users' && req.method === 'GET') {
      const auth = getSessionUser(req);
      if (!auth) {
        return sendJson(res, 401, { error: 'Authentication required.' });
      }
      if (auth.user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Admin access required.' });
      }
      const users = store.listUsers();
      return sendJson(res, 200, { users });
    }

    if (pathname.startsWith('/api/')) {
      return sendJson(res, 404, { error: 'Endpoint not found.' });
    }

    if (req.method === 'GET') {
      return serveStatic(publicDir, pathname, res);
    }

    return sendJson(res, 405, { error: 'Method not allowed.' });
  }

  const server = http.createServer(handleRequest);

  return { server, store, handleRequest };
}

module.exports = { createApp };
