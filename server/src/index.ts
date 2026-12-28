import mongoose from 'mongoose';
import { createApp } from './app.js';
import { connectDb, syncIndexes } from './config/db.js';
import { env } from './config/env.js';

try { await connectDb(); await syncIndexes(); } catch (e) { console.error('Could not start:', (e as Error).message); process.exit(1); }
const server = createApp().listen(env.PORT, () => console.log(`ERP API listening on http://localhost:${env.PORT}`));
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { server.close(async () => { await mongoose.disconnect(); process.exit(0); }); });
