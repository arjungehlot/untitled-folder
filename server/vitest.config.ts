import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['tests/**/*.test.ts'], testTimeout: 60000, hookTimeout: 120000, fileParallelism: false, env: {
  NODE_ENV: 'test', JWT_ACCESS_SECRET: 'test-secret-test-secret-test-secret-test', MONGODB_URI: process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/himalaya_erp_test?replicaSet=rs0',
} } });
