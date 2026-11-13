'use strict';

require('dotenv').config();

const readline = require('readline');
const bcrypt = require('bcryptjs');

const db = require('../db/database');

async function main() {
  console.log('\n  Initialising database...');
  await db.initDatabase();
  console.log('  Database ready.\n');

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise((resolve) => rl.question(q, resolve));

  console.log('  Create a new admin user for KEGRA\n');

  const username = (await ask('Username (3+ chars): ')).trim().toLowerCase();
  if (username.length < 3) {
    console.error('\n  ✗ Username must be at least 3 characters.\n');
    rl.close();
    process.exit(1);
  }
  if (await db.getAdminByUsername(username)) {
    console.error('\n  ✗ Username "' + username + '" is already taken.\n');
    rl.close();
    process.exit(1);
  }

  const email = (await ask('Email (optional, for password resets): ')).trim().toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('\n  ✗ Email is not valid.\n');
    rl.close();
    process.exit(1);
  }
  if (email && await db.getAdminByEmail(email)) {
    console.error('\n  ✗ That email is already in use.\n');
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
    await db.createAdmin({
      username,
      email: email || null,
      passwordHash: hash,
      displayName: displayName || username,
    });
    await db.recordAudit({
      adminId: null,
      adminUsername: username,
      action: 'admin_created',
      targetType: 'admin',
      targetId: null,
      metadata: { via: 'cli' },
      ip: 'cli',
      userAgent: 'scripts/create-admin.js',
    });
    console.log('\n  ✓ Admin user created: ' + username + (email ? ' <' + email + '>' : '') + '\n');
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