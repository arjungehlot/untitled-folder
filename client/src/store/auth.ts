import { create } from 'zustand';

export interface User { _id: string; name: string; email: string; role: { key: string; name: string }; permissions: string[]; mustChangePassword: boolean }
interface AuthState { token: string | null; user: User | null; ready: boolean; signIn: (t: string, u: User) => void; signOut: () => void; setReady: () => void }
export const useAuth = create<AuthState>((set) => ({ token: null, user: null, ready: false, signIn: (token, user) => set({ token, user }), signOut: () => set({ token: null, user: null }), setReady: () => set({ ready: true }) }));
export const can = (perm?: string) => { const p = useAuth.getState().user?.permissions ?? []; return !perm || p.includes('*') || p.includes(perm); };
