import { useState } from 'react';
import type { GameId } from '../../../../packages/shared/src';
import { ADAPTERS } from '../adapters';
import { api, useApp } from '../app';
import { Board, DEFAULT_PREFS, PIECES, THEMES, type BoardPrefs } from '../Board';
import { Button, Card, Chips, Title } from '../ui';

/** Resizes on the device so uploads stay small; the server re-validates type and size. */
async function shrink(file: File) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 5_000_000) throw new Error('bad file');
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 900 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = img.width * scale;
  canvas.height = img.height * scale;
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.7);
}

export function Settings() {
  const { t, me, go, run, reload, lang, toast } = useApp();
  const [game, setGame] = useState<GameId>('chess');
  const saved: BoardPrefs = { ...DEFAULT_PREFS[game], ...me.prefs.boards?.[game] };
  const [drafts, setDrafts] = useState<Partial<Record<GameId, BoardPrefs>>>({});
  const draft = drafts[game] ?? saved; // preview only until "Apply"
  const set = (patch: Partial<BoardPrefs>) => setDrafts({ ...drafts, [game]: { ...draft, ...patch } });
  const save = async (body: object, path = '/api/me/prefs') => {
    if (await run(api(path, 'PUT', body))) { await reload(); toast(t('saved')); }
  };
  const apply = (value: BoardPrefs) => { set(value); void save({ boards: { ...me.prefs.boards, [game]: value } }); };

  return (
    <div className="space-y-3">
      <Title onBack={() => go({ name: 'profile' })}>{t('settings')}</Title>
      <Card className="space-y-2">
        <div className="text-sm font-semibold">{t('language')}</div>
        <Chips value={lang} onChange={(v) => save({ lang: v }, '/api/me/lang')} items={[['uz', 'O‘zbekcha'], ['en', 'English']]} />
        <div className="text-sm font-semibold">{t('appearance')}</div>
        <Chips value={me.prefs.mode ?? 'system'} onChange={(mode) => save({ mode })} items={['dark', 'light', 'system'].map((m) => [m, t(m)])} />
      </Card>
      <Card className="space-y-2 text-sm">
        <div className="font-semibold">{t('boards')}</div>
        <Chips value={game} onChange={(g) => setGame(g as GameId)} items={[['chess', t('chess')], ['checkers', t('checkers')]]} />
        <div className="mx-auto w-3/4">
          <Board game={game} state={ADAPTERS[game].init()} prefs={draft} flipped={draft.flip} lastMove={[52, 36]} canMove={false} onMove={() => {}} />
        </div>
        <div>{t('theme')}</div>
        <Chips value={draft.theme} onChange={(theme) => set({ theme })} items={Object.keys(THEMES[game]).map((n) => [n, n])} />
        <div>{t('pieces')}</div>
        <Chips value={draft.pieces} onChange={(pieces) => set({ pieces })} items={Object.keys(PIECES).map((n) => [n, n])} />
        <div>{t('hints')}</div>
        <Chips value={draft.moveHint} onChange={(v) => set({ moveHint: v as BoardPrefs['moveHint'] })} items={[['dot', t('dot')], ['ring', t('ring')], ['none', t('off')]]} />
        {(['lastMove', 'coords', 'flip'] as const).map((k) => (
          <label key={k} className="flex justify-between">{t(k === 'lastMove' ? 'lastmove' : k === 'flip' ? 'flipdefault' : 'coords')}
            <input type="checkbox" checked={draft[k]} onChange={(e) => set({ [k]: e.target.checked })} />
          </label>
        ))}
        {(['lastColor', 'selectColor'] as const).map((k) => (
          <label key={k} className="flex justify-between">{t(k === 'lastColor' ? 'lastcolor' : 'selectcolor')}
            <input type="color" value={draft[k]} onChange={(e) => set({ [k]: e.target.value })} />
          </label>
        ))}
        <div className="flex gap-2">
          <Button className="flex-1" onClick={() => apply(draft)}>{t('apply')}</Button>
          <Button ghost className="flex-1" onClick={() => apply(DEFAULT_PREFS[game])}>{t('reset')}</Button>
        </div>
      </Card>
      <Card className="space-y-2 text-sm">
        <div className="font-semibold">{t('background')}</div>
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={async (e) => {
          const file = e.target.files?.[0];
          if (file) await shrink(file).then((background) => save({ background })).catch(() => toast(t('e_generic')));
        }} />
        {me.prefs.background && <Button ghost onClick={() => save({ background: null })}>{t('remove')}</Button>}
      </Card>
    </div>
  );
}
