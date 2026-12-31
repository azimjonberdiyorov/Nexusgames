import { useState } from 'react';
import { TIME_CONTROLS } from '../../../../packages/shared/src';
import { api, useApp } from '../app';
import { Button, Card, Chips, Title } from '../ui';
import { useData } from './Social';

const RANK: Record<string, number> = { USER: 0, MODERATOR: 1, ADMIN: 2, SUPER_ADMIN: 3, OWNER: 4 };

export function Admin() {
  const { t, me, go } = useApp();
  const rank = RANK[me.role]!;
  const tabs = [['users', 1], ['reports', 1], ['stats', 2], ['new_tournament', 2], ['announce', 3], ['platform', 4], ['audit', 4]]
    .filter(([, min]) => rank >= (min as number)).map(([id]) => [id as string, t(id as string)] as [string, string]);
  const [tab, setTab] = useState('users');
  return (
    <div className="space-y-3">
      <Title onBack={() => go({ name: 'profile' })}>{t('admin')}</Title>
      <Chips value={tab} onChange={setTab} items={tabs} />
      {tab === 'users' && <Users rank={rank} />}
      {tab === 'reports' && <Reports />}
      {tab === 'stats' && <Json path="/api/admin/stats" />}
      {tab === 'new_tournament' && <NewTournament />}
      {tab === 'announce' && <Announce />}
      {tab === 'platform' && <Platform />}
      {tab === 'audit' && <Json path="/api/admin/audit" />}
    </div>
  );
}

function Json({ path }: { path: string }) {
  const [data] = useData(path);
  return <Card><pre className="overflow-x-auto whitespace-pre-wrap text-xs">{JSON.stringify(data, null, 1)}</pre></Card>;
}

function Users({ rank }: { rank: number }) {
  const { t, run } = useApp();
  const [q, setQ] = useState('');
  const [users, load] = useData<any[]>(`/api/admin/users?q=${encodeURIComponent(q)}`);
  const act = async (path: string, body: object) => { await run(api(path, 'POST', body)); await load(); };
  return (
    <>
      <input className="field" placeholder={t('users')} value={q} onChange={(e) => setQ(e.target.value)} />
      {users?.map((u) => (
        <Card key={u.id} className="space-y-2 !p-3 text-sm">
          <div className="font-semibold">{u.name} <span className="text-muted">#{u.id} · {u.role}</span></div>
          {RANK[u.role]! < rank && (
            <div className="flex gap-2">
              <Button ghost className="flex-1" onClick={() => act(`/api/admin/users/${u.id}/ban`, { banned: !u.banned })}>{t(u.banned ? 'unban' : 'ban')}</Button>
              {rank >= 3 && (
                <select aria-label={t('role')} className="field flex-1" value={u.role} onChange={(e) => act(`/api/admin/users/${u.id}/role`, { role: e.target.value })}>
                  {['USER', 'MODERATOR', 'ADMIN', 'SUPER_ADMIN'].filter((r) => RANK[r]! < rank).map((r) => <option key={r}>{r}</option>)}
                </select>
              )}
            </div>
          )}
        </Card>
      ))}
    </>
  );
}

function Reports() {
  const { t, run } = useApp();
  const [rows, load] = useData<any[]>('/api/admin/reports');
  if (rows && !rows.length) return <Card className="text-center text-sm text-muted">{t('empty')}</Card>;
  return <>{rows?.map((r) => (
    <Card key={r.id} className="space-y-2 text-sm">
      <div>{r.reporter} → <b>{r.target}</b> #{r.target_id}</div><p>{r.text}</p>
      <Button ghost onClick={async () => { await run(api(`/api/admin/reports/${r.id}/resolve`, 'POST', {})); await load(); }}>{t('resolve')}</Button>
    </Card>
  ))}</>;
}

function NewTournament() {
  const { t, run, go } = useApp();
  const [f, setF] = useState({ name: '', game: 'chess', format: 'swiss', timeControl: '5+0', maxPlayers: 16, date: '' });
  const select = (key: 'game' | 'format' | 'timeControl', options: readonly string[]) => (
    <select className="field" value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })}>
      {options.map((o) => <option key={o} value={o}>{t(o)}</option>)}
    </select>
  );
  return (
    <Card className="space-y-2 text-sm">
      <input className="field" placeholder={t('name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      {select('game', ['chess', 'checkers'])}
      {select('format', ['single', 'double', 'round_robin', 'swiss'])}
      {select('timeControl', TIME_CONTROLS)}
      <label className="block">{t('max')}<input type="number" className="field" value={f.maxPlayers} onChange={(e) => setF({ ...f, maxPlayers: Number(e.target.value) })} /></label>
      <label className="block">{t('date')}<input type="datetime-local" className="field" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
      <Button className="w-full" disabled={f.name.trim().length < 2} onClick={async () => {
        const { date, ...body } = f;
        const res = await run(api('/api/admin/tournaments', 'POST', { ...body, startsAt: date ? new Date(date).toISOString() : null }));
        if (res) go({ name: 'tournament', id: res.id });
      }}>{t('create')}</Button>
    </Card>
  );
}

function Announce() {
  const { t, run, toast } = useApp();
  const [text, setText] = useState('');
  return (
    <Card className="space-y-2">
      <textarea className="field h-28 py-2" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
      <Button className="w-full" disabled={text.trim().length < 2} onClick={async () => {
        if (await run(api('/api/admin/announce', 'POST', { text }))) { setText(''); toast(t('sent')); }
      }}>{t('announce')}</Button>
    </Card>
  );
}

function Platform() {
  const { t, run, toast } = useApp();
  const [data] = useData<Record<string, number>>('/api/admin/settings');
  const [edit, setEdit] = useState<Record<string, number>>({});
  return (
    <Card className="space-y-2 text-sm">
      {data && Object.entries(data).map(([k, v]) => (
        <label key={k} className="flex items-center justify-between gap-2">{k}
          <input type="number" className="field !w-24" value={edit[k] ?? v} onChange={(e) => setEdit({ ...edit, [k]: Number(e.target.value) })} />
        </label>
      ))}
      <Button className="w-full" onClick={async () => { if (await run(api('/api/admin/settings', 'PUT', edit))) toast(t('saved')); }}>{t('save')}</Button>
    </Card>
  );
}
