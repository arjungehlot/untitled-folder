/** First-time setup for a real installation: roles, chart of accounts, warehouses and one owner account. No demo data. */
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { connectDb, syncIndexes } from '../config/db.js';
import { User } from '../models/index.js';
import { bootstrap, createUser } from '../services/bootstrap.js';

await connectDb(); await syncIndexes(); await bootstrap();
if (await User.exists({})) console.log('Setup is up to date. Users already exist, so no account was created.');
else {
  const email = process.argv[2]; if (!email?.includes('@')) { console.error('Usage: npm run init -- owner@example.com'); process.exit(1); }
  const password = `${randomBytes(9).toString('base64url')}7a`; await createUser('Owner', email, 'owner', password, { mustChangePassword: true });
  console.log(`Owner account created.\n  Email: ${email}\n  Temporary password: ${password}\nYou will be asked to change it at first sign-in.`);
}
await mongoose.disconnect();
