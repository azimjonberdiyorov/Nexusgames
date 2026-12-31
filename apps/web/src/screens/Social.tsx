import { useCallback, useEffect, useState } from 'react';
import { TIME_CONTROLS, rankName } from '../../../../packages/shared/src';
import { api, tg, useApp } from '../app';
import { Avatar, Button, Card, Chips, Dialog, Title } from '../ui';

export function useData<T = any>(path: string, poll = 0) {
  const [data, setData] = useState<T | null>(null);
  const load = useCallback(() => api<T>(path).then(setData).catch(() => {}), [path]);
  useEffect(() => {
    setData(null);
    void load();
    if (!poll) return;
    const id = setInterval(load, poll);
    return () => clearInterval(id);
  }, [load, poll]);
  return [data, load] as const;
}

export function Rooms() {
  const { t, go } = useApp();
  const [code, setCode] = useState('');
  const [friends] = useData<any[]>('/api/friends');
  const [reportId, setReportId] = useState(0);
  const { run, toast } = useApp();
  const [text, setText] = useState('');
  return (
    <div className="space-y-4">
      <Title>{t('rooms')}</Title>
      <Card className="flex gap-2">
        <input value={code} onChange={(e) => setCode(e.target.value.trim())} placeholder={t('room_code')} className="field" />
        <Button disabled={!code} onClick={() => go({ name: 'room', code })}>{t('join')}</Button>
      </Card>
      <Button ghost className="w-full" onClick={() => go({ name: 'lobby', game: 'chess' })}>{t('create_room')} · {t('chess')}</Button>
      <Button ghost className="w-full" onClick={() => go({ name: 'lobby', game: 'checkers' })}>{t('create_room')} · {t('checkers')}</Button>
      <Card className="space-y-2">
        <div className="font-semibold">{t('friends')}</div>
        {!friends?.length && <div className="text-sm text-muted">{t('empty')}</div>}
        {friends?.map((f) => (
          <div key={f.id} className="flex items-center gap-2 text-sm">
            <Avatar name={f.name} size={28} /><span className="flex-1 truncate">{f.name}</span>
            <button className="text-xs text-muted underline" onClick={() => setReportId(f.id)}>{t('report')}</button>
          </div>
        ))}
      </Card>
      {reportId > 0 && (
        <Dialog>
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={t('report_text')} className="field h-24 py-2" />
          <Button disabled={text.trim().length < 3} onClick={async () => {
            if (await run(api('/api/reports', 'POST', { targetId: reportId, text }))) toast(t('sent'));
            setReportId(0); setText('');
          }}>{t('report')}</Button>
          <Button ghost onClick={() => setReportId(0)}>{t('cancel')}</Button>
        </Dialog>
      )}
    </div>
  );
}

export function Room({ code }: { code: string }) {
  const { t, go, run, me, botUsername, toast } = useApp();
  const [room] = useData(`/api/rooms/${encodeURIComponent(code)}`, 3000);
  const link = botUsername ? `https://t.me/${botUsername}?startapp=${code}` : `${location.origin}/?startapp=${code}`;
  const share = () => {
    const url = `https://t.me/share/url?url=${encodeURIComponent(link)}`;
    if (tg?.openTelegramLink && tg.initData) tg.openTelegramLink(url);
    else window.open(url, '_blank');
  };
  return (
    <div className="space-y-4">
      <Title onBack={() => go({ name: 'rooms' })}>{t('room_code')}: {code}</Title>
      {room && (
        <Card className="space-y-3 text-center">
          <div className="text-lg font-bold">{t(room.game)} · {room.time_control === 'none' ? t('none') : room.time_control}</div>
          <div className="text-sm text-muted">{room.host_name}</div>
          {room.status !== 'open' ? <div>{t('e_room_unavailable')}</div> : room.host_id === me.id ? (
            <>
              <p className="text-sm">{t('room_wait')}</p>
              <div className="flex gap-2">
                <Button className="flex-1" onClick={share}>{t('share')}</Button>
                <Button ghost className="flex-1" onClick={() => navigator.clipboard?.writeText(link).then(() => toast(t('copied')))}>{t('copy')}</Button>
              </div>
            </>
          ) : <Button className="w-full" onClick={() => run(api(`/api/rooms/${encodeURIComponent(code)}/join`, 'POST', {}))}>{t('join')}</Button>}
        </Card>
      )}
    </div>
  );
}

export function Leaderboard() {
  const { t, me } = useApp();
  const [board, setBoard] = useState('global');
  const [period, setPeriod] = useState('all');
  const [page, setPage] = useState(0);
  const [data] = useData(`/api/leaderboard?board=${board}&period=${period}&page=${page}`);
  const row = (r: any) => (
    <div key={r.user_id} className={`flex items-center gap-2 rounded-xl px-2 py-1.5 ${r.user_id === me.id ? 'bg-violet-600/20' : ''}`}>
      <span className="w-7 text-center text-sm font-bold">{r.rank}</span>
      <Avatar name={r.name} url={r.avatar_url} size={32} />
      <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{r.name}</div><div className="text-[11px] text-muted">{t('level')} {r.level}</div></div>
      <span className="font-mono font-bold">{period !== 'all' && board !== 'global' && r.score > 0 ? '+' : ''}{r.score}</span>
    </div>
  );
  const pick = (set: (v: string) => void) => (v: string) => { set(v); setPage(0); };
  return (
    <div className="space-y-3">
      <Title>{t('leaderboard')}</Title>
      <Chips value={board} onChange={pick(setBoard)} items={['global', 'chess', 'checkers'].map((b) => [b, t(b)])} />
      <Chips value={period} onChange={pick(setPeriod)} items={[['day', t('day')], ['week', t('week')], ['month', t('month')], ['all', t('alltime')]]} />
      <Card className="!p-2">{data?.rows.length ? data.rows.map(row) : <div className="p-3 text-center text-sm text-muted">{t('empty')}</div>}</Card>
      {data?.me && <Card className="!p-2"><div className="px-2 text-xs text-muted">{t('your_rank')}</div>{row(data.me)}</Card>}
      <div className="flex gap-2">
        <Button ghost className="flex-1" disabled={!page} onClick={() => setPage(page - 1)}>{t('prev')}</Button>
        <Button ghost className="flex-1" disabled={!data?.more} onClick={() => setPage(page + 1)}>{t('next')}</Button>
      </div>
    </div>
  );
}

export function Profile() {
  const { t, me, go } = useApp();
  const [notes] = useData<any[]>('/api/notifications');
  const sum = (k: string) => me.ratings.reduce((n: number, r: any) => n + r[k], 0);
  return (
    <div className="space-y-3">
      <Card className="flex flex-col items-center gap-1 text-center">
        <Avatar name={me.name} url={me.avatar_url} size={72} />
        <div className="text-lg font-bold">{me.name}</div>
        <div className="text-sm text-muted">{me.username ? `@${me.username} · ` : ''}{me.role}</div>
        <div className="text-sm">{t('level')} {me.level} · {t(`rank_${rankName(me.level)}`)} · {me.xp} XP {me.need ? `(${me.into}/${me.need})` : ''}</div>
      </Card>
      <div className="flex gap-2">
        <Button ghost className="flex-1" onClick={() => go({ name: 'settings' })}>{t('settings')}</Button>
        {me.role !== 'USER' && <Button className="flex-1" onClick={() => go({ name: 'admin' })}>{t('admin')}</Button>}
      </div>
      <Card className="grid grid-cols-4 gap-1 text-center text-xs">
        {[['wins', sum('wins')], ['losses', sum('losses')], ['draws', sum('draws')], ['streak', me.streak]].map(([k, v]) => (
          <div key={k}><div className="text-xl font-bold">{v}</div>{t(k as string)}</div>
        ))}
      </Card>
      <div className="grid grid-cols-2 gap-3">
        {(['chess', 'checkers'] as const).map((g) => {
          const r = me.ratings.find((x: any) => x.game === g);
          return (
            <Card key={g} className="text-center">
              <div className="text-sm text-muted">{t(g)}</div>
              <div className="text-2xl font-bold">{r?.rating ?? 1200}</div>
              <div className="text-xs">{r?.wins ?? 0} / {r?.losses ?? 0} / {r?.draws ?? 0}</div>
            </Card>
          );
        })}
      </div>
      <Card>
        <div className="mb-2 font-semibold">{t('achievements')}</div>
        <div className="flex flex-wrap gap-2 text-xs">
          {me.achievements.length ? me.achievements.map((a: string) => <span key={a} className="rounded-full border border-violet-500 px-2 py-1">🏅 {t(`a_${a}`)}</span>) : <span className="text-muted">{t('empty')}</span>}
        </div>
      </Card>
      <Card className="space-y-1 text-sm">
        <div className="font-semibold">{t('history')}</div>
        {!me.history.length && <div className="text-muted">{t('empty')}</div>}
        {me.history.map((h: any) => (
          <div key={h.id} className="flex justify-between gap-2">
            <span className="truncate">{t(h.game)} · {h.opponent}</span>
            <span className="shrink-0 text-muted">{t(h.winner_id === null ? 'draw' : h.winner_id === me.id ? 'win' : 'loss')} {h.delta !== null && (h.delta > 0 ? `+${h.delta}` : h.delta)}</span>
          </div>
        ))}
      </Card>
      <Card className="space-y-1 text-sm">
        <div className="font-semibold">{t('notifications')}</div>
        {!notes?.length && <div className="text-muted">{t('empty')}</div>}
        {notes?.map((n) => <div key={n.id} className={n.read ? 'text-muted' : ''}>{n.text}</div>)}
      </Card>
    </div>
  );
}

export function Tournaments() {
  const { t, go } = useApp();
  const [list] = useData<any[]>('/api/tournaments');
  return (
    <div className="space-y-3">
      <Title>{t('tournaments')}</Title>
      {list && !list.length && <Card className="text-center text-sm text-muted">{t('empty')}</Card>}
      {list?.map((x) => (
        <button key={x.id} className="block w-full text-left" onClick={() => go({ name: 'tournament', id: x.id })}>
          <Card>
            <div className="font-bold">{x.name}</div>
            <div className="text-xs text-muted">{t(x.game)} · {t(x.format)} · {x.players}/{x.max_players} · {t(x.status)}</div>
            {x.starts_at && <div className="text-xs">{new Date(x.starts_at).toLocaleString()}</div>}
            {x.winner_name && <div className="text-sm">🏆 {x.winner_name}</div>}
          </Card>
        </button>
      ))}
    </div>
  );
}

export function Tournament({ id }: { id: number }) {
  const { t, me, go, run } = useApp();
  const [data, load] = useData(`/api/tournaments/${id}`, 4000);
  if (!data) return null;
  const x = data.tournament;
  const name = (uid: number | null) => data.players.find((p: any) => p.id === uid)?.name ?? t('bye');
  const manage = ['OWNER', 'SUPER_ADMIN', 'ADMIN'].includes(me.role);
  const act = async (path: string, body: object = {}) => { await run(api(path, 'POST', body)); await load(); };
  return (
    <div className="space-y-3">
      <Title onBack={() => go({ name: 'tournaments' })}>{x.name}</Title>
      <div className="text-sm text-muted">{t(x.game)} · {t(x.format)} · {TIME_CONTROLS.includes(x.time_control) && x.time_control === 'none' ? t('none') : x.time_control} · {t(x.status)}</div>
      {x.status === 'registration' && (
        <Button className="w-full" ghost={data.joined} onClick={() => act(`/api/tournaments/${id}/register`, { join: !data.joined })}>{t(data.joined ? 'unregister' : 'register')}</Button>
      )}
      {manage && x.status !== 'finished' && x.status !== 'cancelled' && (
        <div className="flex gap-2">
          {x.status === 'registration' && <Button className="flex-1" onClick={() => act(`/api/admin/tournaments/${id}/start`)}>{t('start')}</Button>}
          <Button ghost className="flex-1" onClick={() => act(`/api/admin/tournaments/${id}/cancel`)}>{t('cancel')}</Button>
        </div>
      )}
      {x.winner_id && <Card className="text-center text-lg font-bold">🏆 {name(x.winner_id)}</Card>}
      {[...new Set<number>(data.matches.map((m: any) => m.round))].reverse().map((round) => (
        <Card key={round} className="space-y-2 text-sm">
          <div className="font-semibold">{t('round')} {round}</div>
          {data.matches.filter((m: any) => m.round === round).map((m: any) => (
            <div key={m.id} className="border-t border-line pt-2">
              <div className="flex justify-between gap-2">
                <span className="truncate">{name(m.white_id)} — {name(m.black_id)}</span>
                <span className="shrink-0 font-mono">{m.result === 'white' ? '1–0' : m.result === 'black' ? '0–1' : m.result === 'draw' ? '½–½' : ''}</span>
              </div>
              {!m.result && x.status === 'running' && !m.session_id && (m.white_id === me.id || m.black_id === me.id) && (
                <Button className="mt-1 w-full" onClick={() => act(`/api/matches/${m.id}/play`)}>{t('ready')}</Button>
              )}
              {!m.result && x.status === 'running' && manage && (
                <div className="mt-1 flex gap-1">
                  {([['white', '1–0'], ['draw', '½'], ['black', '0–1']] as const).map(([result, label]) => (
                    <Button key={result} ghost className="!min-h-8 flex-1 !py-1 text-xs" onClick={() => act(`/api/admin/matches/${m.id}/result`, { result })}>{label}</Button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </Card>
      ))}
      <Card className="space-y-1 text-sm">
        <div className="font-semibold">{t('leaderboard')} ({data.players.length}/{x.max_players})</div>
        {data.standings.map((s: any, i: number) => <div key={s.id} className="flex justify-between"><span>{i + 1}. {name(s.id)}</span><span className="font-mono">{s.points}</span></div>)}
      </Card>
    </div>
  );
}
