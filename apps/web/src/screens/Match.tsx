import { useEffect, useRef, useState } from 'react';
import { Flag, RotateCcw } from 'lucide-react';
import { parseTimeControl, type Color, type GameId } from '../../../../packages/shared/src';
import { ADAPTERS } from '../adapters';
import { createAi } from '../ai';
import { tg, useApp, type Screen } from '../app';
import { Board, DEFAULT_PREFS, type BoardPrefs } from '../Board';
import { Avatar, Button, Card, Dialog, Title } from '../ui';

const fmt = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Re-renders while a clock is running; returns time elapsed since `since`. */
function useElapsed(running: boolean, since: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [running, since]);
  return running ? Math.max(0, now - since) : 0;
}

export const usePrefs = (game: GameId): BoardPrefs => ({ ...DEFAULT_PREFS[game], ...useApp().me.prefs.boards?.[game] });

interface ViewProps {
  game: GameId; state: string; moves: string[]; lastMove: number[] | null; clock: Record<Color, number> | null;
  names: Record<Color, { name: string; extra?: string; avatar?: string | null }>; perspective: Color;
  canMove: boolean; over: { winner: Color | null; reason: string } | null; notice?: string;
  onMove: (id: string) => void; onResign: (color: Color) => void; onExit: () => void; onAgain?: () => void;
}

function MatchView(p: ViewProps) {
  const { t, me } = useApp();
  const prefs = usePrefs(p.game);
  const [flip, setFlip] = useState(prefs.flip);
  const [confirm, setConfirm] = useState(false);
  const [closed, setClosed] = useState(false);
  useEffect(() => { if (p.over) tg?.HapticFeedback?.notificationOccurred('success'); }, [!!p.over]);
  const flipped = (p.perspective === 'b') !== flip;
  const top: Color = flipped ? 'w' : 'b';
  const turn = ADAPTERS[p.game].turn(p.state);
  const pieces = ADAPTERS[p.game].board(p.state);
  const full = p.game === 'chess' ? 16 : 12;
  const result = p.over && (p.over.reason === 'aborted' ? t('r_aborted') : p.over.winner === null ? t('draw') : t(p.over.winner === 'w' ? 'white_wins' : 'black_wins'));

  const bar = (c: Color) => (
    <div className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 ${turn === c && !p.over ? 'border-violet-500' : 'border-line'} bg-card`}>
      <Avatar name={p.names[c].name} url={p.names[c].avatar} size={30} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold">{p.names[c].name}</div>
        <div className="text-[11px] text-muted">{t(c === 'w' ? 'you_white' : 'you_black')} {p.names[c].extra} · {t('captured')}: {full - pieces.filter((x) => x && x.color !== c).length}</div>
      </div>
      {p.clock && <div className="font-mono text-lg font-bold tabular-nums">{fmt(p.clock[c])}</div>}
    </div>
  );

  return (
    <div className="-mx-1 space-y-2 rounded-2xl bg-cover p-1" style={me.prefs.background ? { backgroundImage: `url(${me.prefs.background})` } : undefined}>
      <Title onBack={p.onExit}>{t(p.game)}</Title>
      {p.notice && <div className="rounded-xl bg-amber-500/20 p-2 text-center text-sm">{p.notice}</div>}
      {bar(top)}
      <Board game={p.game} state={p.state} prefs={prefs} flipped={flipped} lastMove={p.lastMove} canMove={p.canMove && !p.over} onMove={p.onMove} />
      {bar(top === 'w' ? 'b' : 'w')}
      <div className="flex gap-2">
        <Button ghost className="flex-1" onClick={() => setFlip(!flip)}><RotateCcw size={14} className="mr-1 inline" />{t('flip')}</Button>
        {!p.over && <Button ghost className="flex-1" onClick={() => setConfirm(true)}><Flag size={14} className="mr-1 inline" />{t('resign')}</Button>}
        {p.over && p.onAgain && <Button className="flex-1" onClick={() => { setClosed(false); p.onAgain!(); }}>{t('new_game')}</Button>}
      </div>
      <Card className="!p-3">
        <div className="mb-1 text-xs font-semibold text-muted">{t('moves')}</div>
        <div className="flex max-h-20 flex-wrap gap-x-2 overflow-y-auto font-mono text-xs">
          {p.moves.map((m, i) => <span key={i}>{i % 2 === 0 && `${i / 2 + 1}. `}{m}</span>)}
        </div>
      </Card>
      {confirm && !p.over && (
        <Dialog>
          <p>{t('resign_confirm')}</p>
          <div className="flex gap-2">
            <Button className="flex-1" onClick={() => { setConfirm(false); p.onResign(p.perspective); }}>{t('yes')}</Button>
            <Button ghost className="flex-1" onClick={() => setConfirm(false)}>{t('no')}</Button>
          </div>
        </Dialog>
      )}
      {p.over && !closed && (
        <Dialog>
          <div className="text-sm text-muted">{t('game_over')}</div>
          <div className="text-2xl font-bold">{result}</div>
          {p.over.reason !== 'aborted' && <div className="text-sm">{t(`r_${p.over.reason}`)}</div>}
          <Button className="w-full" onClick={() => setClosed(true)}>OK</Button>
        </Dialog>
      )}
    </div>
  );
}

/** Local two-player and vs-AI games. They are unrated and award no XP. */
export function OfflineMatch({ game, tc, mode, level = 'beginner' }: Extract<Screen, { name: 'match' }>) {
  const { t, go, me } = useApp();
  const adapter = ADAPTERS[game];
  const time = parseTimeControl(tc);
  const base = time && time !== 'none' ? time : null;
  const fresh = () => ({
    state: adapter.init(), moves: [] as string[], last: null as number[] | null, since: Date.now(),
    clock: base && { w: base.base, b: base.base }, over: null as { winner: Color | null; reason: string } | null,
  });
  const [s, setS] = useState(fresh);
  const turn = adapter.turn(s.state);
  const human = mode === 'local' || turn === 'w';
  const elapsed = useElapsed(!!s.clock && !s.over && s.moves.length > 0, s.since);
  const clock = s.clock && { ...s.clock, [turn]: s.clock[turn] - elapsed };

  const move = (id: string) => setS((prev) => {
    const next = !prev.over && adapter.apply(prev.state, id);
    if (!next) return prev;
    const mover = adapter.turn(prev.state);
    const spent = prev.moves.length ? Date.now() - prev.since : 0;
    const status = adapter.status(next.state);
    return {
      state: next.state, moves: [...prev.moves, next.notation], last: next.move.path, since: Date.now(),
      clock: prev.clock && { ...prev.clock, [mover]: prev.clock[mover] - spent + base!.inc },
      over: status.over ? { winner: status.winner, reason: status.reason! } : null,
    };
  });

  useEffect(() => {
    if (clock && !s.over && clock[turn] <= 0) setS((v) => ({ ...v, clock, over: { winner: turn === 'w' ? 'b' : 'w', reason: 'timeout' } }));
  });

  const ai = useRef<ReturnType<typeof createAi> | null>(null);
  useEffect(() => {
    if (mode !== 'ai') return;
    ai.current = createAi(game, level, move);
    return () => ai.current?.stop();
  }, []);
  useEffect(() => {
    if (human || s.over) return;
    const id = setTimeout(() => ai.current?.think(s.state, adapter.legalMoves(s.state).map((m) => m.id)), 350);
    return () => clearTimeout(id);
  }, [s.state, !!s.over]);

  return (
    <MatchView game={game} state={s.state} moves={s.moves} lastMove={s.last} clock={clock} perspective="w" canMove={human} over={s.over}
      names={mode === 'ai'
        ? { w: { name: me.name, avatar: me.avatar_url }, b: { name: `AI · ${t(level)}` } }
        : { w: { name: `${t('you_white')} 1` }, b: { name: `${t('you_black')} 2` } }}
      notice={!human && !s.over ? t('thinking') : undefined}
      onMove={move}
      onResign={() => setS((v) => ({ ...v, over: { winner: (mode === 'ai' ? 'b' : turn === 'w' ? 'b' : 'w'), reason: 'resign' } }))}
      onExit={() => go({ name: 'lobby', game })}
      onAgain={() => { setS(fresh()); }} />
  );
}

export function OnlineMatch({ view, connected }: { view: any; connected: boolean }) {
  const { t, go, send, me, reload } = useApp();
  const turn: Color = view?.turn ?? 'w';
  const elapsed = useElapsed(!!view?.clock && !view?.over, view?.at ?? 0);
  if (!view) return <div className="space-y-6 p-4"><Title onBack={() => { void reload(); go({ name: 'games' }); }}>{t('games')}</Title><div className="text-center text-muted">…</div></div>;
  const mine: Color = view.players.w.id === me.id ? 'w' : 'b';
  const rival = view.players[mine === 'w' ? 'b' : 'w'];
  const awayMs = view.away?.[rival.id];
  return (
    <MatchView game={view.game} state={view.state} moves={view.moves} lastMove={view.lastMove}
      clock={view.clock && { ...view.clock, [turn]: view.clock[turn] - elapsed }}
      perspective={mine} canMove={connected && turn === mine} over={view.over ? { winner: view.winner, reason: view.reason } : null}
      names={{
        w: { name: view.players.w.name, avatar: view.players.w.avatar, extra: `(${view.players.w.rating})` },
        b: { name: view.players.b.name, avatar: view.players.b.avatar, extra: `(${view.players.b.rating})` },
      }}
      notice={!connected ? t('reconnecting') : awayMs !== undefined && !view.over ? `${t('away')} ${fmt(awayMs - (Date.now() - view.at))}` : undefined}
      onMove={(move) => send({ t: 'move', id: view.id, move })}
      onResign={() => send({ t: 'resign', id: view.id })}
      onExit={() => { void reload(); go({ name: 'games' }); }} />
  );
}
