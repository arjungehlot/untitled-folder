// Runs the API and the web app together. Ctrl+C stops both.
import { spawn } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const kids = ['server', 'client'].map((d) => spawn('npm run dev', { cwd: path.join(root, d), stdio: 'inherit', shell: true }));
const stop = () => { for (const k of kids) k.kill(); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
for (const k of kids) k.on('exit', (c) => { stop(); process.exitCode = c ?? 0; });
