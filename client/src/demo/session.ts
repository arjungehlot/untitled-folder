import type { User } from '@/store/auth';
import { find, table } from './store';

/** Demo sign-in: no password is checked, because nothing here is real data. */
export function demoUser(key: string): User | null {
  const u = table('users').find((x) => x._id === key || x.email === key.trim().toLowerCase()); if (!u?.isActive) return null; const role = find('roles', u.role);
  try { sessionStorage.setItem('himalaya-demo-user', u._id); } catch { /* private mode */ }
  return { _id: u._id, name: u.name, email: u.email, role: { key: role.key, name: role.name }, permissions: role.permissions, mustChangePassword: false };
}
export const demoUsers = () => table('users').filter((u) => u.isActive);
