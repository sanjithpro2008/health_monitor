/**
 * Backend gateway. Defaults to the local backend (npm run dev in backend/, port 5000).
 * Set VITE_API_BASE_URL / VITE_WS_URL in frontend/.env when the backend runs on another machine.
 */
export const API_BASE_URL: string = (import.meta.env.VITE_API_BASE_URL as string | undefined) || 'http://localhost:5000';
export const WS_URL: string = (import.meta.env.VITE_WS_URL as string | undefined) || 'ws://localhost:5000/ws';

/* Legacy (the first prototype stored data in Supabase). The app now needs the backend for login, roles and realtime. */
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL ?? '';
export const SUPABASE_ANON_KEY: string = import.meta.env.VITE_SUPABASE_ANON_KEY ?? '';

export const usingRestBackend = true;
export const dataModeLabel = 'Backend API';
