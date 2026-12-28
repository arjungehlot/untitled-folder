import mongoose from 'mongoose';
import { env } from './env.js';

// Every query made inside connection.transaction() joins that transaction automatically,
// so a service cannot accidentally write outside it.
mongoose.set('transactionAsyncLocalStorage', true);
mongoose.set('strictQuery', true);

export async function connectDb(uri = env.MONGODB_URI) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid') {
    throw new Error('MongoDB must run as a replica set because this system uses transactions. See docs/DEPLOYMENT.md.');
  }
}

export async function syncIndexes() {
  for (const m of Object.values(mongoose.models)) {
    await m.createCollection();
    await m.syncIndexes();
  }
}
