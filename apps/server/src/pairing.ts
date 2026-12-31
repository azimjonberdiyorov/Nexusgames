/** Pure tournament pairing logic. */
export type Format = 'single' | 'double' | 'round_robin' | 'swiss';
export interface PMatch { round: number; white: number; black: number | null; result: 'white' | 'black' | 'draw' | 'bye' | null }
export type Pair = [number, number | null];

export function standings(players: number[], matches: PMatch[]) {
  const t = new Map(players.map((id) => [id, { id, points: 0, losses: 0, buchholz: 0, whites: 0, byes: 0, opp: [] as number[] }]));
  for (const m of matches) {
    const w = t.get(m.white)!;
    const b = m.black === null ? null : t.get(m.black)!;
    if (!b) { w.points += 1; w.byes++; continue; }
    w.whites++;
    w.opp.push(b.id);
    b.opp.push(w.id);
    if (m.result === 'white') { w.points += 1; b.losses++; }
    else if (m.result === 'black') { b.points += 1; w.losses++; }
    else if (m.result === 'draw') { w.points += 0.5; b.points += 0.5; }
  }
  for (const s of t.values()) s.buchholz = s.opp.reduce((n, id) => n + t.get(id)!.points, 0);
  return [...t.values()].sort((a, b) => b.points - a.points || b.buchholz - a.buchholz || a.losses - b.losses);
}

export function totalRounds(format: Format, n: number) {
  if (format === 'round_robin') return n % 2 ? n : n - 1;
  if (format === 'swiss') return Math.ceil(Math.log2(n));
  return Infinity; // elimination runs until one player is left
}

/** Pairs a list; with an odd count the player with the fewest byes sits out. */
function pairUp(ids: number[], table: ReturnType<typeof standings>, avoidRematch: boolean): Pair[] {
  const info = new Map(table.map((s) => [s.id, s]));
  const rest = [...ids];
  const out: Pair[] = [];
  if (rest.length % 2) {
    const bye = [...rest].reverse().sort((a, b) => info.get(a)!.byes - info.get(b)!.byes)[0]!;
    rest.splice(rest.indexOf(bye), 1);
    out.push([bye, null]);
  }
  while (rest.length) {
    const a = rest.shift()!;
    let i = avoidRematch ? rest.findIndex((b) => !info.get(a)!.opp.includes(b)) : 0;
    if (i < 0) i = 0;
    const b = rest.splice(i, 1)[0]!;
    out.push(info.get(a)!.whites <= info.get(b)!.whites ? [a, b] : [b, a]);
  }
  return out;
}

/** Returns the next round's pairings, or [] when the tournament is over. `players` is in seed order. */
export function nextRound(format: Format, players: number[], matches: PMatch[]): Pair[] {
  const round = matches.reduce((n, m) => Math.max(n, m.round), 0) + 1;
  const table = standings(players, matches);
  if (format === 'round_robin') {
    if (round > totalRounds(format, players.length)) return [];
    const ring: (number | null)[] = players.length % 2 ? [...players, null] : [...players];
    const [head, ...tail] = ring;
    for (let r = 1; r < round; r++) tail.unshift(tail.pop()!);
    const order = [head!, ...tail];
    return Array.from({ length: order.length / 2 }, (_, i): Pair => {
      const a = order[i]!;
      const b = order[order.length - 1 - i]!;
      if (a === null) return [b!, null];
      if (b === null) return [a, null];
      return round % 2 ? [a, b] : [b, a];
    });
  }
  if (format === 'swiss') {
    return round > totalRounds(format, players.length) ? [] : pairUp(table.map((s) => s.id), table, true);
  }
  const limit = format === 'single' ? 1 : 2;
  const losses = new Map(table.map((s) => [s.id, s.losses]));
  const alive = players.filter((id) => losses.get(id)! < limit);
  if (alive.length <= 1) return [];
  if (format === 'single') return pairUp(alive, table, false);
  // Double elimination: players meet within the same loss bracket; the two bracket winners play the final.
  const upper = alive.filter((id) => losses.get(id) === 0);
  const lower = alive.filter((id) => losses.get(id) === 1);
  if (upper.length <= 1 && lower.length <= 1) return pairUp(alive, table, false);
  return [upper, lower].flatMap((g) => (g.length === 1 ? [[g[0]!, null] as Pair] : g.length ? pairUp(g, table, true) : []));
}
