import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DoorOpen, Gamepad2, Medal, Trophy, User } from 'lucide-react';
import { api, ApiError, AppContext, connect, signIn, tg, type App, type Screen } from './app';
import { translate, type Lang } from './i18n';
import { Admin } from './screens/Admin';
import { Games, Lobby, Rules } from './screens/Games';
import { OfflineMatch, OnlineMatch } from './screens/Match';
import { Settings } from './screens/Settings';
import { Leaderboard, Profile, Room, Rooms, Tournament, Tournaments } from './screens/Social';
import './styles.css';

const TABS = [['games', Gamepad2], ['rooms', DoorOpen], ['tournaments', Trophy], ['leaderboard', Medal], ['profile', User]] as const;
const guessLang: Lang = (tg?.initDataUnsafe?.user?.language_code ?? navigator.language).startsWith('en') ? 'en' : 'uz';

function Root() {
  const [me, setMe] = useState<any>(null);
  const [botUsername, setBot] = useState('');
  const [screen, go] = useState<Screen>({ name: 'games' });
  const [error, setError] = useState('');
  const [toastText, setToast] = useState('');
  const [view, setView] = useState<any>(null);
  const [queued, setQueued] = useState(false);
  const [connected, setConnected] = useState(false);
  const socket = useRef<ReturnType<typeof connect> | null>(null);
  const lang: Lang = me?.lang ?? guessLang;
  const t = useCallback((k: string) => translate(lang, k), [lang]);
  const tRef = useRef(t);
  tRef.current = t;

  const toast = useCallback((text: string) => { setToast(text); setTimeout(() => setToast(''), 3500); }, []);
  const errorText = (code: string) => { const k = `e_${code}`; const s = tRef.current(k); return s === k ? tRef.current('e_generic') : s; };
  const reload = useCallback(async () => setMe(await api('/api/me')), []);

  useEffect(() => {
    tg?.ready();
    tg?.expand();
    let cancelled = false;
    (async () => {
      try {
        const { botUsername } = await signIn();
        if (cancelled) return;
        setBot(botUsername);
        await reload();
        socket.current = connect((m) => {
          if (m.t === 'game') {
            setQueued(false);
            setView({ ...m.game, at: Date.now() });
            if (m.game.over) void reload();
            // Jump to the board only when a game starts, so leaving it stays possible.
            else if (m.game.moves.length === 0) go({ name: 'online' });
          } else if (m.t === 'ready') { setQueued(false); if (m.activeGame) socket.current?.send({ t: 'sync' }); else setView((v: any) => (v?.over ? v : null)); }
          else if (m.t === 'queued') setQueued(true);
          else if (m.t === 'unqueued') setQueued(false);
          else if (m.t === 'notify') toast(m.text);
          else if (m.t === 'error') toast(errorText(m.code));
        }, setConnected);
        const code = tg?.initDataUnsafe?.start_param || new URLSearchParams(location.search).get('startapp');
        if (code && /^[\w-]{4,20}$/.test(code)) go({ name: 'room', code });
      } catch (e) {
        setError(e instanceof ApiError && e.message === 'banned' ? 'e_banned' : 'open_tg');
      }
    })();
    return () => { cancelled = true; socket.current?.close(); };
  }, []);

  const mode = me?.prefs.mode ?? 'system';
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = mode === 'dark' || (mode === 'system' && (tg?.initData ? tg.colorScheme === 'dark' : media.matches));
      document.documentElement.classList.toggle('dark', dark);
      tg?.setHeaderColor?.(dark ? '#070a16' : '#f4f6fc');
      tg?.setBackgroundColor?.(dark ? '#070a16' : '#f4f6fc');
    };
    apply();
    media.addEventListener('change', apply);
    tg?.onEvent?.('themeChanged', apply);
    return () => { media.removeEventListener('change', apply); tg?.offEvent?.('themeChanged', apply); };
  }, [mode]);

  if (!me) return <div className="grid min-h-screen place-items-center p-8 text-center">{error ? t(error) : <span className="animate-pulse text-2xl font-black">NEXUS GAMES</span>}</div>;

  const app: App = {
    me, lang, t, go, reload, toast, botUsername, queued,
    send: (m) => socket.current?.send(m),
    run: async (p) => { try { return await p; } catch (e) { toast(errorText((e as Error).message)); return undefined; } },
  };
  const s = screen;
  return (
    <AppContext.Provider value={app}>
      <main className="mx-auto max-w-md px-3 pb-24" style={{ paddingTop: 'calc(12px + var(--tg-content-safe-area-inset-top, 0px) + var(--tg-safe-area-inset-top, env(safe-area-inset-top, 0px)))' }}>
        {s.name === 'games' && <Games />}
        {s.name === 'rules' && <Rules game={s.game} />}
        {s.name === 'lobby' && <Lobby game={s.game} />}
        {s.name === 'match' && <OfflineMatch key={`${s.game}${s.mode}${s.level}`} {...s} />}
        {s.name === 'online' && <OnlineMatch key={view?.id} view={view} connected={connected} />}
        {s.name === 'rooms' && <Rooms />}
        {s.name === 'room' && <Room code={s.code} />}
        {s.name === 'tournaments' && <Tournaments />}
        {s.name === 'tournament' && <Tournament id={s.id} />}
        {s.name === 'leaderboard' && <Leaderboard />}
        {s.name === 'profile' && <Profile />}
        {s.name === 'settings' && <Settings />}
        {s.name === 'admin' && <Admin />}
      </main>
      {toastText && <div className="fixed inset-x-4 bottom-24 z-40 rounded-xl bg-violet-700 p-3 text-center text-sm text-white">{toastText}</div>}
      {s.name !== 'match' && s.name !== 'online' && (
        <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-card/95 backdrop-blur" style={{ paddingBottom: 'var(--tg-safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))' }}>
          <div className="mx-auto grid max-w-md grid-cols-5">
            {TABS.map(([name, Icon]) => (
              <button key={name} onClick={() => go({ name })} className={`flex flex-col items-center gap-0.5 py-2 text-[10px] ${s.name === name ? 'text-violet-500' : 'text-muted'}`}>
                <Icon size={20} />{t(name)}
              </button>
            ))}
          </div>
        </nav>
      )}
    </AppContext.Provider>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>);
