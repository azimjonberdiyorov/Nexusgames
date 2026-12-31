import { useEffect, useState } from 'react';
import { Info, Search } from 'lucide-react';
import { TIME_CONTROLS, parseTimeControl, rankName } from '../../../../packages/shared/src';
import { api, useApp, type Screen } from '../app';
import { Avatar, Button, Card, Chips, Title } from '../ui';

/** Original flat illustrations; replace with final artwork in public/ when available. */
const ART: Record<string, [string, string]> = {
  chess: ['♞', 'from-blue-600 to-indigo-900'], checkers: ['⛃', 'from-violet-600 to-fuchsia-900'], backgammon: ['⚀', 'from-amber-600 to-stone-900'],
  domino: ['🁓', 'from-slate-500 to-slate-900'], reversi: ['◐', 'from-emerald-600 to-emerald-950'], durak: ['♠', 'from-rose-600 to-rose-950'], tictactoe: ['✕', 'from-cyan-600 to-sky-950'],
};

export function Games() {
  const { me, t, go } = useApp();
  const [catalog, setCatalog] = useState<any[]>([]);
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  useEffect(() => { api('/api/catalog').then(setCatalog).catch(() => {}); }, []);
  const shown = catalog.filter((g) =>
    (filter === 'all' || (filter === 'soon' ? !g.released : g.category === filter)) && t(g.id).toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="space-y-4">
      <Card className="flex items-center gap-3">
        <Avatar name={me.name} url={me.avatar_url} size={48} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-bold">{me.name}</div>
          <div className="text-xs text-muted">{t('level')} {me.level} · {t(`rank_${rankName(me.level)}`)} · {me.xp} XP</div>
          <div className="mt-1.5 h-1.5 rounded-full bg-line"><div className="h-full rounded-full bg-gradient-to-r from-blue-500 to-violet-500" style={{ width: `${me.need ? (me.into / me.need) * 100 : 100}%` }} /></div>
        </div>
      </Card>
      {me.activeGame && <Button className="w-full" onClick={() => go({ name: 'online' })}>{t('resume')}</Button>}
      <label className="flex items-center gap-2 rounded-xl border border-line bg-card px-3">
        <Search size={16} className="text-muted" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('search')} className="h-11 w-full bg-transparent outline-none" />
      </label>
      <Chips value={filter} onChange={setFilter} items={['all', 'board', 'casual', 'card', 'soon'].map((c) => [c, t(c)])} />
      <div className="grid grid-cols-2 gap-3">
        {shown.map((g) => (
          <Card key={g.id} className="!p-2">
            <div className={`relative grid h-24 place-items-center rounded-xl bg-gradient-to-br text-6xl text-white drop-shadow-lg ${ART[g.id]![1]}`}>
              {ART[g.id]![0]}
              <button aria-label={t('rules')} onClick={() => go({ name: 'rules', game: g.id })} className="absolute right-1.5 top-1.5 rounded-full bg-black/30 p-1.5"><Info size={14} /></button>
            </div>
            <div className="mt-2 px-1 text-sm font-bold">{t(g.id)}</div>
            <div className="h-4 px-1 text-[11px] text-muted">{g.released && g.active !== null ? `${g.active} ${t('playing')}` : ''}</div>
            <Button className="mt-1 w-full" ghost={!g.released} disabled={!g.released} onClick={() => go({ name: 'lobby', game: g.id })}>{t(g.released ? 'play' : 'soon')}</Button>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function Rules({ game }: { game: string }) {
  const { t, go } = useApp();
  return (
    <div className="space-y-4">
      <Title onBack={() => go({ name: 'games' })}>{t(game)}</Title>
      <Card className="text-sm leading-relaxed">{t(game === 'chess' || game === 'checkers' ? `rules_${game}` : 'rules_soon')}</Card>
    </div>
  );
}

export function Lobby({ game }: { game: 'chess' | 'checkers' }) {
  const { t, go, send, run, queued } = useApp();
  const [tc, setTc] = useState('5+0');
  const [custom, setCustom] = useState({ min: 20, inc: 5 });
  const [ai, setAi] = useState(false);
  const time = tc === 'custom' ? `${custom.min}+${custom.inc}` : tc;
  const valid = parseTimeControl(time) !== null;
  const local = (s: Partial<Screen>) => go({ name: 'match', game, tc: time, ...s } as Screen);
  const createRoom = async () => {
    const res = await run(api('/api/rooms', 'POST', { game, timeControl: time }));
    if (res) go({ name: 'room', code: res.code });
  };

  return (
    <div className="space-y-4">
      <Title onBack={() => { send({ t: 'unqueue' }); go({ name: 'games' }); }}>{t(game)}</Title>
      <Card className="space-y-2">
        <div className="text-sm font-semibold">{t('time')}</div>
        <Chips value={tc} onChange={setTc} items={[...TIME_CONTROLS, 'custom'].map((c) => [c, c === 'none' || c === 'custom' ? t(c) : c])} />
        {tc === 'custom' && (
          <div className="flex gap-2 text-xs">
            {(['min', 'inc'] as const).map((k) => (
              <label key={k} className="flex-1">{t(k === 'min' ? 'minutes' : 'increment')}
                <input type="number" value={custom[k]} onChange={(e) => setCustom({ ...custom, [k]: Number(e.target.value) })} className="field mt-1" />
              </label>
            ))}
          </div>
        )}
      </Card>
      {queued ? (
        <Card className="space-y-3 text-center"><div className="animate-pulse">{t('searching')}</div><Button ghost onClick={() => send({ t: 'unqueue' })}>{t('cancel')}</Button></Card>
      ) : (
        <div className="grid gap-2">
          <Button disabled={!valid} onClick={() => send({ t: 'queue', game, tc: time })}>{t('online')}</Button>
          <Button ghost disabled={!valid} onClick={createRoom}>{t('friend')}</Button>
          <Button ghost disabled={!valid} onClick={() => local({ mode: 'local' } as any)}>{t('local')}</Button>
          <Button ghost disabled={!valid} onClick={() => setAi(!ai)}>{t('ai')}</Button>
          {ai && (
            <Card className="space-y-2">
              <div className="text-sm font-semibold">{t('level_pick')}</div>
              <div className="grid grid-cols-3 gap-2">
                {(['beginner', 'intermediate', 'expert'] as const).map((level) => (
                  <Button key={level} className="!px-1 text-xs" onClick={() => local({ mode: 'ai', level } as any)}>{t(level)}</Button>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
