const authView = document.getElementById('auth-view');
const adminView = document.getElementById('admin-view');
const userView = document.getElementById('user-view');

const authTitle = document.getElementById('auth-title');
const authSubtitle = document.getElementById('auth-subtitle');
const statusBanner = document.getElementById('status-banner');

const loginForm = document.getElementById('login-form');
const loginUsername = document.getElementById('login-username');
const loginPassword = document.getElementById('login-password');

const registerForm = document.getElementById('register-form');
const registerUsername = document.getElementById('register-username');
const registerPassword = document.getElementById('register-password');

const showRegisterBtn = document.getElementById('show-register-btn');
const showLoginBtn = document.getElementById('show-login-btn');

const adminUsernameLabel = document.getElementById('admin-username-label');
const userUsernameLabel = document.getElementById('user-username-label');
const usersTbody = document.getElementById('users-tbody');
const usersCount = document.getElementById('users-count');

const adminLogoutBtn = document.getElementById('admin-logout-btn');
const userLogoutBtn = document.getElementById('user-logout-btn');

function setBanner(message, type) {
  if (!message) {
    statusBanner.textContent = '';
    statusBanner.className = 'banner hidden';
    return;
  }
  statusBanner.textContent = message;
  statusBanner.className = `banner banner-${type}`;
}

function showAuthMode(mode) {
  authView.classList.remove('hidden');
  adminView.classList.add('hidden');
  userView.classList.add('hidden');

  if (mode === 'register') {
    loginForm.classList.add('hidden');
    registerForm.classList.remove('hidden');
    authTitle.textContent = 'Create Account';
    authSubtitle.textContent = 'Register a new user account';
  } else {
    registerForm.classList.add('hidden');
    loginForm.classList.remove('hidden');
    authTitle.textContent = 'Welcome Back';
    authSubtitle.textContent = 'Sign in with your username and password';
  }
}

async function apiRequest(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

function renderUsersTable(users) {
  usersTbody.innerHTML = '';
  usersCount.textContent = String(users.length);

  for (const user of users) {
    const tr = document.createElement('tr');

    const tdName = document.createElement('td');
    tdName.textContent = user.username;

    const tdRole = document.createElement('td');
    const pill = document.createElement('span');
    pill.className = `role-pill ${
      user.role === 'admin' ? 'role-admin' : 'role-user'
    }`;
    pill.textContent = user.role;
    tdRole.appendChild(pill);

    const tdCreated = document.createElement('td');
    tdCreated.textContent = new Date(user.createdAt).toLocaleString();

    tr.append(tdName, tdRole, tdCreated);
    usersTbody.appendChild(tr);
  }
}

async function showDashboard(user) {
  setBanner('');
  authView.classList.add('hidden');

  if (user.role === 'admin') {
    userView.classList.add('hidden');
    adminView.classList.remove('hidden');
    adminUsernameLabel.textContent = user.username;

    const { ok, data } = await apiRequest('/api/users');
    if (ok && Array.isArray(data.users)) {
      renderUsersTable(data.users);
    }
    return;
  }

  adminView.classList.add('hidden');
  userView.classList.remove('hidden');
  userUsernameLabel.textContent = user.username;
}

showRegisterBtn.addEventListener('click', () => {
  setBanner('');
  registerForm.reset();
  showAuthMode('register');
  registerUsername.focus();
});

showLoginBtn.addEventListener('click', () => {
  setBanner('');
  showAuthMode('login');
  loginUsername.focus();
});

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  setBanner('');

  const { ok, data } = await apiRequest('/api/login', {
    method: 'POST',
    body: JSON.stringify({
      username: loginUsername.value,
      password: loginPassword.value,
    }),
  });

  if (!ok) {
    setBanner(data.error || 'Login failed.', 'error');
    return;
  }

  loginForm.reset();
  await showDashboard(data.user);
});

registerForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  setBanner('');

  const username = registerUsername.value.trim();
  const password = registerPassword.value;

  const { ok, data } = await apiRequest('/api/register', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });

  if (!ok) {
    setBanner(data.error || 'Could not create account.', 'error');
    return;
  }

  registerForm.reset();
  showAuthMode('login');
  loginUsername.value = data.user.username;
  loginPassword.value = '';
  setBanner('Account created! Please sign in.', 'success');
  loginPassword.focus();
});

async function handleLogout() {
  await apiRequest('/api/logout', { method: 'POST' });
  showAuthMode('login');
  setBanner('You have been logged out.', 'success');
}

adminLogoutBtn.addEventListener('click', handleLogout);
userLogoutBtn.addEventListener('click', handleLogout);

(async function init() {
  const { ok, data } = await apiRequest('/api/me');
  if (ok && data.user) {
    await showDashboard(data.user);
  } else {
    showAuthMode('login');
  }
})();
