const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const USERNAME_PATTERN = /^[a-zA-Z0-9_.-]{3,32}$/;
const MIN_PASSWORD_LENGTH = 4;

/**
 * Hash a plaintext password with a random 16-byte salt using scrypt.
 */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

/**
 * Verify a plaintext password against a stored salt and scrypt hash.
 */
function verifyPassword(password, salt, expectedHash) {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

/**
 * Strip sensitive cryptographic fields before returning a user record.
 */
function toPublicUser(user) {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    createdAt: user.createdAt,
  };
}

/**
 * File-backed user store supporting a single seeded admin and self-registered users.
 */
class UserStore {
  constructor(dataFile, adminConfig = {}) {
    this.dataFile = dataFile;
    this.adminUsername = (adminConfig.username || 'admin').trim();
    this.adminPassword = adminConfig.password || 'admin123';
    this._ensureInitialized();
  }

  _ensureInitialized() {
    const dir = path.dirname(this.dataFile);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const users = this._readUsers();
    const hasAdmin = users.some((u) => u.role === 'admin');
    if (!hasAdmin) {
      const { salt, hash } = hashPassword(this.adminPassword);
      users.unshift({
        id: crypto.randomUUID(),
        username: this.adminUsername,
        role: 'admin',
        salt,
        hash,
        createdAt: new Date().toISOString(),
      });
      this._writeUsers(users);
    }
  }

  _readUsers() {
    if (!fs.existsSync(this.dataFile)) {
      return [];
    }
    const raw = fs.readFileSync(this.dataFile, 'utf8').trim();
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  }

  _writeUsers(users) {
    const tmpFile = `${this.dataFile}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(users, null, 2), 'utf8');
    fs.renameSync(tmpFile, this.dataFile);
  }

  /**
   * Register a new regular user account. Role is always fixed to 'user'.
   */
  createUser(username, password) {
    const cleanUsername = typeof username === 'string' ? username.trim() : '';
    const cleanPassword = typeof password === 'string' ? password : '';

    if (!USERNAME_PATTERN.test(cleanUsername)) {
      return {
        error: 'Username must be 3-32 characters using letters, numbers, ".", "_" or "-".',
        status: 400,
      };
    }

    if (cleanPassword.length < MIN_PASSWORD_LENGTH) {
      return {
        error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
        status: 400,
      };
    }

    const users = this._readUsers();
    const exists = users.some(
      (u) => u.username.toLowerCase() === cleanUsername.toLowerCase()
    );
    if (exists) {
      return { error: 'That username is already taken.', status: 409 };
    }

    const { salt, hash } = hashPassword(cleanPassword);
    const newUser = {
      id: crypto.randomUUID(),
      username: cleanUsername,
      role: 'user',
      salt,
      hash,
      createdAt: new Date().toISOString(),
    };
    users.push(newUser);
    this._writeUsers(users);

    return { user: toPublicUser(newUser), status: 201 };
  }

  /**
   * Validate username and password and return the public user object on match.
   */
  authenticate(username, password) {
    const cleanUsername = typeof username === 'string' ? username.trim() : '';
    const cleanPassword = typeof password === 'string' ? password : '';
    if (!cleanUsername || !cleanPassword) {
      return null;
    }

    const users = this._readUsers();
    const record = users.find(
      (u) => u.username.toLowerCase() === cleanUsername.toLowerCase()
    );
    if (!record || !verifyPassword(cleanPassword, record.salt, record.hash)) {
      return null;
    }
    return toPublicUser(record);
  }

  /**
   * Look up a user by ID without exposing password hashes.
   */
  findById(id) {
    const users = this._readUsers();
    const record = users.find((u) => u.id === id);
    return record ? toPublicUser(record) : null;
  }

  /**
   * List all user accounts without exposing password hashes.
   */
  listUsers() {
    return this._readUsers().map(toPublicUser);
  }
}

module.exports = { UserStore };
