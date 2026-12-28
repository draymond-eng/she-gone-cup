// Everything the statistics, career, record, activity and scenario pages show, worked out from the
// recorded results. Nothing here is typed in or stored.
//
// An "archive" is { edition, scores, side, media }, one per year.
import { computeRound, computeStandings, teamName } from './scoring.js';
import { birdies, closest, feet, GAMES, sandies, skins, snake } from './sidegames.js';

const has = (round, id) => round.games.find((g) => g.id === id);
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
const inc = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };

/** What each golfer did in one round. */
export function roundFacts(edition, round, scores = {}, side = {}) {
  const res = computeRound(round, scores);
  const snk = has(round, 'snake') ? snake(round, side) : { holder: null, count: {}, putts: {} };
  const skin = has(round, 'skins') ? skins(round, res).count : {};
  const facts = round.teams.flatMap((team, s) => team.map((id) => {
    const mate = team.find((x) => x !== id);
    const w = res.official?.winner;
    const mine = res.holes.filter((h) => h.gross[id] != null);
    const all = mine.length === 18;
    return {
      id, mate, edition, round, res, side: s,
      result: w == null ? null : w === 'half' ? 'tied' : w === s ? 'won' : 'lost',
      gross: all ? res.players[id].gross : null, net: all ? res.players[id].net : null,
      birdies: mine.filter((h) => h.gross[id] === h.par - 1).length, eagles: mine.filter((h) => h.gross[id] <= h.par - 2).length,
      pars: mine.filter((h) => h.gross[id] === h.par).length, played: mine.length,
      // Won the hole for the team alone: beat both opponents, and the partner's net was higher.
      solo: res.holes.filter((h) => h.winner === s && h.net[id] < h.net[mate]).length,
      putts: snk.putts[id] ?? 0, puttHoles: Object.keys(side.putts?.[id] ?? {}).length, threePutts: snk.count[id] ?? 0,
      skins: skin[id] ?? 0, snake: snk.holder === id, dinner: res.dinner.state === 'owed' && res.dinner.team === s,
    };
  }));
  return { round, res, facts };
}

const factsOf = ({ edition: e, scores, side }) => e.rounds.map((r) => roundFacts(e, r, scores[r.id], side[r.id]));

/** Everyone sharing the best value. rows: [{ id, value }] */
function lead(rows, low = false) {
  const ok = rows.filter((r) => r.value != null);
  if (!ok.length) return { value: null, ids: [] };
  const value = (low ? Math.min : Math.max)(...ok.map((r) => r.value));
  return { value, ids: [...new Set(ok.filter((r) => r.value === value).map((r) => r.id))], rows: ok.filter((r) => r.value === value) };
}

/** One tournament's leaders, live. */
export function tournamentStats(arc) {
  const { edition: e, side } = arc;
  const rounds = factsOf(arc), facts = rounds.flatMap((r) => r.facts);
  const players = e.players.map((p) => {
    const f = facts.filter((x) => x.id === p.id), t = { player: p, id: p.id };
    for (const k of ['birdies', 'eagles', 'pars', 'played', 'solo', 'putts', 'puttHoles', 'threePutts', 'skins']) t[k] = sum(f, (x) => x[k]);
    return t;
  });
  const by = (k) => { const l = lead(players.map((p) => ({ id: p.id, value: p[k] || null }))); return l; };
  const best = (k) => lead(facts.map((f) => ({ id: f.id, value: f[k], round: f.round })), true);
  // Fewest putts only means something over the same number of holes.
  const most = Math.max(...players.map((p) => p.puttHoles));
  return {
    players, rounds,
    mvp: by('solo'), birdies: by('birdies'), skins: by('skins'), threePutts: by('threePutts'),
    putting: { ...lead(players.map((p) => ({ id: p.id, value: most && p.puttHoles === most ? p.putts : null })), true), holes: most },
    net: best('net'), gross: best('gross'),
    pins: rounds.flatMap(({ round, res }) => ['ctp', 'greenie'].filter((g) => has(round, g)).map((g) => {
      const hole = has(round, g).hole, x = closest(round, res, side[round.id], hole, g === 'greenie');
      return { game: g, round, hole, ids: x.winners, inches: x.entries.find((t) => t.id === x.winners[0])?.inches };
    })),
  };
}

const finals = (arcs) => arcs.flatMap((a) => factsOf(a).filter((r) => r.round.final).flatMap((r) => r.facts));
const RECORD = { won: 'w', lost: 'l', tied: 't' };

/** Career totals for every golfer who has ever entered, from finalized rounds. arcs run oldest first. */
export function careers(arcs) {
  const out = new Map();
  for (const { edition } of arcs) for (const p of edition.players) out.set(p.id, { ...out.get(p.id), id: p.id, player: p }); // newest details win
  const every = finals(arcs);
  for (const c of out.values()) {
    const f = every.filter((x) => x.id === c.id);
    const count = (list) => { const r = { w: 0, l: 0, t: 0 }; for (const x of list) if (x.result) r[RECORD[x.result]]++; return r; };
    const low = (k) => f.filter((x) => x[k] != null).sort((a, b) => a[k] - b[k])[0] ?? null;
    Object.assign(c, count(f), {
      rounds: f.length, titles: arcs.filter((a) => a.edition.championId === c.id).map((a) => a.edition.year),
      appearances: new Set(f.map((x) => x.edition.id)).size, bestGross: low('gross'), bestNet: low('net'),
      birdies: sum(f, (x) => x.birdies), eagles: sum(f, (x) => x.eagles), threePutts: sum(f, (x) => x.threePutts),
      snakes: f.filter((x) => x.snake).length, dinners: f.filter((x) => x.dinner).length,
      mates: [...new Set(f.map((x) => x.mate))].map((id) => ({ id, ...count(f.filter((x) => x.mate === id)) })),
      finishes: arcs.filter((a) => a.edition.rounds.every((r) => r.final) && f.some((x) => x.edition.id === a.edition.id)).map((a) => {
        const row = computeStandings(a.edition, a.scores).rows.find((r) => r.player.id === c.id);
        return { year: a.edition.year, id: a.edition.id, rank: row.rank, tied: row.tiedRank, points: row.points, differential: row.differential, champion: a.edition.championId === c.id };
      }).reverse(),
    });
  }
  return [...out.values()].sort((a, b) => b.titles.length - a.titles.length || b.w - a.w || a.l - b.l);
}

/** All-time records: [{ title, value, holders: [{ ids, note }] }]. dinners: ledger entries, when signed in. */
export function records(arcs, dinners = null) {
  const all = careers(arcs), every = finals(arcs);
  const where = (f) => `${f.edition.year}, ${f.round.course.name}`;
  const total = (title, k, unit) => { const l = lead(all.map((c) => ({ id: c.id, value: k(c) || null }))); return { title, value: l.value && unit(l.value), holders: l.ids.map((id) => ({ ids: [id] })) }; };
  const low = (title, k) => { const l = lead(every.map((f) => ({ id: f.id, value: f[k], f })), true); return { title, value: l.value, holders: (l.rows ?? []).map((r) => ({ ids: [r.id], note: where(r.f) })) }; };
  const n = (one, many = `${one}s`) => (v) => `${v} ${v === 1 ? one : many}`;

  const wins = every.filter((f) => f.result === 'won' && f.res.official);
  const size = (f) => f.res.official.margin * 100 + f.res.official.left;
  const top = Math.max(0, ...wins.map(size));
  const big = [...new Map(wins.filter((f) => size(f) === top).map((f) => [`${f.edition.id}${f.round.id}`, f])).values()];

  const perYear = arcs.flatMap((a) => a.edition.players.map((p) => ({ id: p.id, year: a.edition.year, value: sum(every.filter((f) => f.edition === a.edition && f.id === p.id), (f) => f.birdies) || null })));
  const bird = lead(perYear);
  const streak = lead(all.map((c) => {
    let run = 0, most = 0;
    for (const f of every.filter((x) => x.id === c.id)) { run = f.result === 'won' ? run + 1 : 0; most = Math.max(most, run); }
    return { id: c.id, value: most || null };
  }));
  const out = [
    total('Most championships', (c) => c.titles.length, n('title')), total('Most match wins', (c) => c.w, n('win')),
    low('Lowest gross round', 'gross'), low('Lowest net round', 'net'),
    { title: 'Largest match-play victory', value: big[0]?.res.official.text ?? null, holders: big.map((f) => ({ ids: f.round.teams[f.side], note: where(f) })) },
    { title: 'Most birdies in a tournament', value: bird.value && n('birdie')(bird.value), holders: (bird.rows ?? []).map((r) => ({ ids: [r.id], note: String(r.year) })) },
    { title: 'Longest winning streak', value: streak.value && n('match', 'matches')(streak.value), holders: streak.ids.map((id) => ({ ids: [id] })) },
    total('Most Snake losses', (c) => c.snakes, n('loss', 'losses')), total('Most dinners paid', (c) => c.dinners, n('dinner')),
  ];
  if (dinners) {
    const bills = arcs.flatMap(({ edition: e }) => e.rounds.map((r) => {
      const mine = dinners.filter((d) => d.edition_id === e.id && d.round_id === r.id && d.category === 'dinner');
      return { e, r, value: sum(mine, (d) => d.cents) || null, ids: [...new Set(mine.flatMap((d) => d.shares))] };
    }));
    const l = lead(bills);
    out.push({ title: 'Most expensive dinner loss', value: l.value && money(l.value), holders: (l.rows ?? []).map((b) => ({ ids: b.ids, note: `${b.e.year}, ${b.r.course.name}` })) });
  }
  return out;
}

// ── Activity ────────────────────────────────────────────────────────────────
/** What has happened, newest first, in playing order: [{ round, hole, text, kind }] */
export function activity({ edition: e, scores, side }) {
  const short = (id) => e.players.find((p) => p.id === id)?.short ?? '?';
  const names = (ids) => ids.map(short).join(' and ');
  const out = [];
  for (const round of e.rounds) {
    const { res } = roundFacts(e, round, scores[round.id], side[round.id]);
    if (!res.started) continue;
    const s = side[round.id] ?? {}, ids = round.teams.flat(), team = (t) => names(round.teams[t]);
    const add = (hole, kind, text) => out.push({ round, hole, kind, text });
    const takes = has(round, 'snake') ? snake(round, s).takes : [];
    const won = has(round, 'skins') ? skins(round, res).won : [];
    let was = 0, held = null;
    for (const h of res.holes) {
      for (const id of ids) {
        const g = h.gross[id];
        if (g === 1) add(h.hole, 'birdie', `${short(id)} makes a hole in one!`);
        else if (g != null && g <= h.par - 2) add(h.hole, 'birdie', `${short(id)} makes an eagle.`);
        else if (g === h.par - 1) add(h.hole, 'birdie', `${short(id)} makes a birdie.`);
        if (has(round, 'sandies') && s.bunker?.[id]?.[h.hole] && g != null && g <= h.par) add(h.hole, 'side', `${short(id)} makes a sandy.`);
      }
      for (const g of ['ctp', 'greenie']) {
        if (has(round, g)?.hole !== h.hole) continue;
        const x = closest(round, res, s, h.hole, g === 'greenie');
        if (x.winners.length) add(h.hole, 'side', `${names(x.winners)} ${round.final ? (x.winners.length > 1 ? 'share' : 'wins') : x.winners.length > 1 ? 'share the lead for' : 'leads'} ${g === 'ctp' ? 'closest to the pin' : 'the greenie'} at ${feet(x.entries.find((t) => t.id === x.winners[0]).inches)}.`);
      }
      const skin = won.find((w) => w.hole === h.hole);
      if (skin) add(h.hole, 'side', `${short(skin.player)} wins ${skin.skins === 1 ? 'a skin' : `${skin.skins} skins`}.`);
      const take = takes.find((t) => t.hole === h.hole);
      if (take?.player) { add(h.hole, 'snake', take.player === held ? `${short(take.player)} three-putts again and keeps the Snake.` : `${short(take.player)} has the Snake.`); held = take.player; }
      if (h.lead != null && h.lead !== was && !(res.official && h.hole >= res.official.hole)) add(h.hole, 'match', h.lead === 0 ? 'The match is all square.' : `${team(h.lead > 0 ? 0 : 1)} go ${Math.abs(h.lead)} UP.`);
      if (h.lead != null) was = h.lead;
      if (res.official?.hole === h.hole) add(h.hole, 'win', res.official.winner === 'half' ? 'The match is halved.' : `${team(res.official.winner)} win their match ${res.official.text}.`);
      if (h.hole === 18 && res.dinner.state === 'owed' && res.complete) add(18, 'dinner', `${team(res.dinner.team)} are paying for dinner.`);
      if (h.hole === 18 && round.final && held && takes.at(-1).player) add(18, 'snake', `${short(held)} finishes with the Snake and buys the first round of drinks.`);
    }
    if (round.final) {
      const x = has(round, 'sandies') && sandies(round, res, s).winners;
      if (x?.length) add(18, 'side', `${names(x)} ${x.length > 1 ? 'share' : 'wins'} the sandies.`);
      add(18, 'final', `${round.name} is final.`);
    }
  }
  if (e.championId) out.push({ round: e.rounds.at(-1), hole: 18, kind: 'win', text: `${short(e.championId)} wins the ${e.year} ${e.name.replace(/^The /, '')}!` });
  return out.reverse();
}

// ── Championship scenarios ──────────────────────────────────────────────────
/** Splits the margins (own side's view) into runs: [[from, to], ...] */
function runs(ms) {
  const out = [];
  for (const m of [...ms].sort((a, b) => a - b)) { if (out.length && out.at(-1)[1] === m - 1) out.at(-1)[1] = m; else out.push([m, m]); }
  return out;
}
function describe(ms, lo, hi, team) {
  if (ms.length === hi - lo + 1) return 'whatever happens in the final round';
  const holes = (n) => `${n} ${n === 1 ? 'hole' : 'holes'}`;
  return runs(ms).map(([a, b]) => {
    if (a === b) return a === 0 ? `${team} tie` : `${team} ${a > 0 ? 'win' : 'lose'} by exactly ${holes(Math.abs(a))}`;
    if (b === hi) return a === 1 ? `${team} win` : a === 0 ? `${team} win or tie` : a > 0 ? `${team} win by ${a} or more` : `${team} win, tie or lose by no more than ${holes(-a)}`;
    if (a === lo) return b === -1 ? `${team} lose` : b === 0 ? `${team} lose or tie` : b < 0 ? `${team} lose by ${-b} or more` : `${team} lose, tie or win by no more than ${holes(b)}`;
    const side = (n) => (n === 0 ? 'a tie' : `${n > 0 ? 'winning' : 'losing'} by ${Math.abs(n)}`);
    return `${team} finish anywhere from ${side(a)} to ${side(b)}`;
  }).join(', or if ');
}

/**
 * What each golfer needs. With one round left it checks every possible final margin; earlier it can
 * only say who can still reach the top on points.
 */
export function scenarios({ edition: e, scores }) {
  const st = computeStandings(e, scores);
  const open = e.rounds.filter((r) => !r.final);
  const rows = st.rows;
  if (!open.length) return { stage: 'done', st };
  const short = (id) => e.players.find((p) => p.id === id).short;
  const award = (round, id, d) => { // d: final margin from team 0's side
    const s = round.teams.findIndex((t) => t.includes(id));
    if (s < 0) return [0, 0];
    const m = s ? -d : d;
    return [m > 0 ? e.points.win : m < 0 ? e.points.loss : e.points.tie, m];
  };

  if (open.length > 1) {
    const alive = new Set();
    const walk = (i, totals) => {
      if (i === open.length) { const top = Math.max(...Object.values(totals)); for (const id in totals) if (totals[id] === top) alive.add(id); return; }
      for (const d of [1, 0, -1]) walk(i + 1, Object.fromEntries(Object.entries(totals).map(([id, p]) => [id, p + award(open[i], id, d)[0]])));
    };
    if (open.length <= 6) walk(0, Object.fromEntries(rows.map((r) => [r.player.id, r.points])));
    else rows.forEach((r) => alive.add(r.player.id));
    return { stage: 'early', st, left: open.length, alive: rows.filter((r) => alive.has(r.player.id)), out: rows.filter((r) => !alive.has(r.player.id)) };
  }

  const [round] = open, res = computeRound(round, scores[round.id]);
  if (res.complete) return { stage: 'played', st: computeStandings(e, scores, { provisional: true }), round };
  const known = sum(res.holes, (h) => (h.winner === 0 ? 1 : h.winner === 1 ? -1 : 0));
  const unknown = res.holes.filter((h) => h.winner == null).length;
  const results = [];
  for (let d = known - unknown; d <= known + unknown; d++) {
    let top = rows.map((r) => { const [p, m] = award(round, r.player.id, d); return { id: r.player.id, points: r.points + p, differential: r.differential + m }; });
    const keep = (k) => { const v = Math.max(...top.map((x) => x[k])); top = top.filter((x) => x[k] === v); };
    keep('points');
    // Net totals and putting contests cannot be known yet, so the check stops there.
    for (const t of e.tiebreakers) { if (t !== 'differential') break; keep('differential'); }
    results.push({ d, top: top.map((x) => x.id) });
  }
  const next = e.tiebreakers.find((t) => t !== 'differential') ?? null;
  const players = rows.map((r) => {
    const id = r.player.id, s = round.teams.findIndex((t) => t.includes(id));
    const sign = s === 1 ? -1 : 1, team = s < 0 ? teamName(e, round, 0) : teamName(e, round, s);
    const mine = results.map((x) => ({ m: x.d * sign, top: x.top }));
    const lo = Math.min(...mine.map((x) => x.m)), hi = Math.max(...mine.map((x) => x.m));
    const win = mine.filter((x) => x.top.length === 1 && x.top[0] === id).map((x) => x.m);
    const ties = new Map();
    for (const x of mine) if (x.top.length > 1 && x.top.includes(id)) { const k = x.top.filter((y) => y !== id).map(short).join(' and '); ties.set(k, [...(ties.get(k) ?? []), x.m]); }
    return {
      player: r.player, row: r, clinched: win.length === mine.length, alive: win.length > 0 || ties.size > 0,
      win: win.length ? describe(win, lo, hi, team) : null, ties: [...ties].map(([who, ms]) => ({ who, when: describe(ms, lo, hi, team) })),
    };
  });
  return { stage: 'final', st, round, res, next, players };
}

// ── Ledger ──────────────────────────────────────────────────────────────────
// Every entry is "payer covered cents for shares". A repayment is the same thing: the person paying
// back covers that amount for the person they owed.
export const CATEGORIES = { lodging: 'Accommodations', golf: 'Golf', transport: 'Transportation', dinner: 'Dinner wager', side: 'Side game payout', drinks: 'First-round drinks', other: 'Other', payment: 'Repayment' };
export const money = (cents) => `${cents < 0 ? '−' : ''}$${(Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** What a side game is worth, in words. `stake` is in cents. */
export const stakeText = (g) => (!g.stake ? '' : g.id === 'birdies' ? `${money(g.stake)} each into the pool` : `${money(g.stake)}${g.id === 'skins' ? ' a skin' : ''} from each of the others`);

/** Side-game winnings of every finalized round, as ledger entries worked out from the scores. */
export function winnings({ edition: e, scores, side }) {
  return e.rounds.filter((r) => r.final).flatMap((r) => {
    const res = computeRound(r, scores[r.id]), s = side[r.id], ids = r.teams.flat();
    return r.games.filter((g) => g.stake).flatMap((g) => {
      const entry = (payer, cents, shares, detail) => ({ worked: true, edition_id: e.id, round_id: r.id, category: 'side', note: `${GAMES[g.id].name}${detail ? `, ${detail}` : ''}`, cents, payer, shares });
      if (g.id === 'skins') {
        const { count } = skins(r, res);
        return ids.filter((id) => count[id]).map((id) => entry(id, g.stake * count[id] * (ids.length - 1), ids.filter((x) => x !== id), `${count[id]} won`));
      }
      if (g.id === 'birdies') { // everyone puts in the stake, and each birdie takes an equal share of the pool
        const { count } = birdies(r, res), shares = ids.flatMap((id) => Array(count[id]).fill(id)), cents = splitCents(g.stake * ids.length, shares.length);
        return ids.filter((id) => count[id]).map((id) => entry(id, sum(cents.filter((_, i) => shares[i] === id), (c) => c), ids, `${count[id]} of ${shares.length}`));
      }
      const won = g.id === 'sandies' ? sandies(r, res, s).winners : closest(r, res, s, g.hole, g.id === 'greenie').winners;
      const lost = ids.filter((id) => !won.includes(id));
      if (!won.length || !lost.length) return [];
      return won.map((id, i) => entry(id, splitCents(g.stake * lost.length, won.length)[i], lost, won.length > 1 ? 'shared' : ''));
    });
  });
}

/** Splits to the cent: any odd cents go to the first names listed. */
export const splitCents = (cents, n) => Array.from({ length: n }, (_, i) => Math.floor(cents / n) + (i < cents % n ? 1 : 0));

/** { balance: { id: cents }, transfers: [{ from, to, cents }] }, settling up in as few payments as is practical. */
export function settle(entries) {
  const balance = {};
  for (const x of entries) {
    inc(balance, x.payer, x.cents);
    splitCents(x.cents, x.shares.length).forEach((c, i) => inc(balance, x.shares[i], -c));
  }
  const left = Object.entries(balance).map(([id, c]) => ({ id, c })), transfers = [];
  for (;;) {
    left.sort((a, b) => a.c - b.c || a.id.localeCompare(b.id));
    const owes = left[0], owed = left.at(-1);
    if (!owes || owes.c >= 0) break;
    const cents = Math.min(-owes.c, owed.c);
    transfers.push({ from: owes.id, to: owed.id, cents });
    owes.c += cents; owed.c -= cents;
  }
  return { balance, transfers };
}
