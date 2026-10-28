'use strict';

require('dotenv').config();

const path = require('path');
const readline = require('readline');
const bcrypt = require('bcryptjs');

const db = require('../db/database');

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise((resolve) => rl.question(q, resolve));

  console.log('\n  Create a new admin user for Terra Verde\n');

  const username = (await ask('Username (3+ chars): ')).trim().toLowerCase();
  if (username.length < 3) {
    console.error('\n  ✗ Username must be at least 3 characters.\n');
    rl.close();
    process.exit(1);
  }

  if (db.getAdminByUsername(username)) {
    console.error('\n  ✗ Username "' + username + '" is already taken.\n');
    rl.close();
    process.exit(1);
  }

  const displayName = (await ask('Display name (optional): ')).trim();

  const password = await ask('Password (8+ chars): ');
  if (password.length < 8) {
    console.error('\n  ✗ Password must be at least 8 characters.\n');
    rl.close();
    process.exit(1);
  }

  const confirm = await ask('Confirm password: ');
  if (password !== confirm) {
    console.error('\n  ✗ Passwords do not match.\n');
    rl.close();
    process.exit(1);
  }

  const hash = bcrypt.hashSync(password, 12);

  try {
    db.createAdmin({
      username,
      passwordHash: hash,
      displayName: displayName || username
    });
    console.log('\n  ✓ Admin user created: ' + username + '\n');
  } catch (err) {
    console.error('\n  ✗ Could not create user:', err.message, '\n');
    rl.close();
    process.exit(1);
  }

  rl.close();
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});