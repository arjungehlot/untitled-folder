// Installs both apps and creates server/.env with a random secret. Safe to run again.
import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 20 || (major === 20 && minor < 19)) { console.error(`Node.js 20.19 or newer is needed. You have ${process.versions.node}.`); process.exit(1); }
for (const d of ['server', 'client']) { console.log(`Installing ${d}...`); execSync('npm install', { cwd: path.join(root, d), stdio: 'inherit' }); }
const env = path.join(root, 'server', '.env');
if (!existsSync(env)) { writeFileSync(env, readFileSync(`${env}.example`, 'utf8').replace(/^JWT_ACCESS_SECRET=.*$/m, `JWT_ACCESS_SECRET=${randomBytes(48).toString('hex')}`)); console.log('Created server/.env'); }
console.log('\nReady. Next: start MongoDB (npm run db), load demo data (npm run seed), then npm run dev.');
