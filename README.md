# Role Login Website

A lightweight login website built with Node.js (zero external dependencies) and configured for VS Code.

## Features
- **Login page** with username and password.
- **Create Account** flow so visitors can register new user accounts.
- **Single Admin account** (`admin` / `admin123` by default):
  - Displays `hello admin`
  - Lists all registered users and their roles
- **Regular User view**:
  - Displays `hello user`

## Run in VS Code
1. Open `C:\Users\uppul\.gemini\antigravity\scratch\role-login-app` in VS Code.
2. Press **F5** (uses `.vscode/launch.json`) or run `npm start` in the VS Code integrated terminal.
3. Open `http://127.0.0.1:3000` in your browser.

## Run Tests
```bash
npm test
```
