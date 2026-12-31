import { createContext, useContext } from 'react';
import type { Lang } from './i18n';

export const tg: any = (window as any).Telegram?.WebApp;
let token = '';

export class ApiError extends Error {}

export async function api<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? 'generic');
  return data as T;
}

export async function signIn() {
  const initData: string = tg?.initData ?? '';
  // ?dev=2 selects a test account; the server accepts it only with DEV_AUTH=true outside production.
  const devUser = Number(new URLSearchParams(location.search).get('dev') ?? 1);
  const res = await api<{ token: string; botUsername: string }>('/api/login', 'POST', initData ? { initData } : { devUser });
  token = res.token;
  return res;
}

export function connect(onMessage: (m: any) => void, onState: (up: boolean) => void) {
  let ws: WebSocket;
  let closed = false;
  let ping: number;
  const open = () => {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => {
      ws.send(JSON.stringify({ t: 'auth', token }));
      ping = window.setInterval(() => ws.send(JSON.stringify({ t: 'ping' })), 25_000);
    };
    ws.onmessage = (e) => { onState(true); onMessage(JSON.parse(e.data)); };
    ws.onclose = async (e) => {
      clearInterval(ping);
      onState(false);
      if (closed || e.code === 4003) return;
      if (e.code === 4001) await signIn().catch(() => {});
      setTimeout(() => !closed && open(), 1500);
    };
  };
  open();
  return {
    send: (m: object) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(m)),
    close: () => { closed = true; ws.close(); },
  };
}

export interface App {
  me: any;
  lang: Lang;
  t: (key: string) => string;
  go: (screen: Screen) => void;
  reload: () => Promise<void>;
  send: (m: object) => void;
  toast: (text: string) => void;
  /** Runs an API call and shows a translated error if it fails. */
  run: <T>(p: Promise<T>) => Promise<T | undefined>;
  botUsername: string;
  queued: boolean;
}

export type Screen =
  | { name: 'games' | 'rooms' | 'tournaments' | 'leaderboard' | 'profile' | 'settings' | 'admin' }
  | { name: 'lobby'; game: 'chess' | 'checkers' }
  | { name: 'rules'; game: string }
  | { name: 'match'; mode: 'local' | 'ai'; game: 'chess' | 'checkers'; tc: string; level?: 'beginner' | 'intermediate' | 'expert' }
  | { name: 'online' }
  | { name: 'room'; code: string }
  | { name: 'tournament'; id: number };

export const AppContext = createContext<App>(null as unknown as App);
export const useApp = () => useContext(AppContext);
