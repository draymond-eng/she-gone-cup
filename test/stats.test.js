import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeStandings } from '../js/scoring.js';
import { seedEdition } from '../js/seed.js';
import { activity, careers, money, records, scenarios, settle, splitCents, tournamentStats, winnings } from '../js/stats.js';

/** Everyone makes net par, then `win` lists who beats it by one on which holes: { dray: [1, 2] }. */
function play(round, holes = 18, win = {}) {
  const out = {};
  for (const id of round.teams.flat()) {
    out[id] = {};
    for (let h = 1; h <= holes; h++) {
      const si = round.course.si[h - 1], s = round.strokes[id];
      out[id][h] = round.course.pars[h - 1] + Math.floor(s / 18) + (si <= s % 18 ? 1 : 0) - (win[id]?.includes(h) ? 1 : 0);
    }
  }
  return out;
}
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const [r1, r2, r3] = seedEdition.rounds;
const year = (y, final, scores, side = {}, extra = {}) => ({
  edition: { ...seedEdition, id: String(y), year: y, rounds: seedEdition.rounds.map((r, i) => ({ ...r, final: i < final })), ...extra }, scores, side,
});

test('tournament leaders come from the scores', () => {
  const arc = year(2027, 0, { r1: play(r1, 18, { marcus: [1, 2, 3], sean: [3, 4] }) }, { r1: { putts: { dray: { 1: 2, 2: 3 }, julio: { 1: 1, 2: 1 }, marcus: { 1: 1 } } } });
  const t = tournamentStats(arc);
  assert.deepEqual([t.mvp.ids, t.mvp.value], [['marcus'], 2]); // hole 3 was won by both, so by neither alone
  assert.deepEqual([t.birdies.ids, t.birdies.value], [['marcus'], 3]);
  assert.deepEqual([t.net.ids, t.net.value], [['marcus'], 69]);
  assert.deepEqual([t.gross.ids, t.gross.value], [['marcus'], 69]);
  assert.deepEqual([t.putting.ids, t.putting.value, t.putting.holes], [['julio'], 2, 2]); // Marcus has fewer putts, but over one hole
  assert.deepEqual(t.threePutts.ids, ['dray']);
  assert.deepEqual(tournamentStats(year(2027, 0, {})).mvp.ids, []);
});

test('activity reads like the round went', () => {
  const side = { r1: { putts: { julio: { 2: 3 } }, dist: { sean: { 16: 50 } } } };
  const text = (arc) => activity(arc).reverse().map((x) => `${x.hole} ${x.text}`);
  const live = text(year(2027, 0, { r1: play(r1, 16, { marcus: [1], sean: [2] }) }, side));
  assert.deepEqual(live.slice(0, 5), ['1 Marcus makes a birdie.', '1 Marcus and Sean go 1 UP.', '2 Julio has the Snake.', '2 Marcus and Sean go 2 UP.', '16 Sean leads closest to the pin at 4 ft 2 in.']);
  const done = text(year(2027, 1, { r1: play(r1, 18, { marcus: [1], sean: [2] }) }, side));
  for (const line of ['16 Sean wins closest to the pin at 4 ft 2 in.', '17 Marcus and Sean win their match 2 & 1.', '18 Dray and Julio are paying for dinner.', '18 Julio finishes with the Snake and buys the first round of drinks.', '18 Round I is final.']) assert.ok(done.includes(line), `${line}\n${done.join('\n')}`);
  assert.deepEqual(activity(year(2027, 0, {})), []);
});

test('careers and records span years and ignore rounds still in play', () => {
  const a = year(2027, 3, { r1: play(r1, 18, { dray: range(1, 10) }), r2: play(r2, 18, { dray: [1] }), r3: play(r3, 18, { dray: [1, 2] }) }, { r1: { putts: { sean: { 4: 3 } } } }, { championId: 'dray' });
  const b = year(2028, 1, { r1: play(r1, 18, { dray: [1] }), r2: play(r2, 18, { sean: range(1, 18) }) });
  const all = careers([a, b]), dray = all.find((c) => c.id === 'dray'), sean = all.find((c) => c.id === 'sean');
  assert.deepEqual([dray.w, dray.l, dray.t, dray.titles, dray.appearances], [4, 0, 0, [2027], 2]);
  assert.deepEqual(dray.mates.find((m) => m.id === 'julio'), { id: 'julio', w: 2, l: 0, t: 0 });
  assert.deepEqual([dray.finishes[0].rank, dray.finishes.length, dray.bestNet.net], [1, 1, 62]);
  assert.deepEqual([sean.snakes, sean.threePutts, sean.dinners, sean.l], [1, 1, 3, 3]);
  const rec = Object.fromEntries(records([a, b], [{ edition_id: '2027', round_id: 'r1', category: 'dinner', cents: 41250, payer: 'dray', shares: ['marcus', 'sean'] }]).map((r) => [r.title, r]));
  assert.deepEqual([rec['Most championships'].value, rec['Longest winning streak'].value, rec['Lowest net round'].value], ['1 title', '4 matches', 62]);
  assert.deepEqual([rec['Largest match-play victory'].value, rec['Largest match-play victory'].holders[0].ids], ['10 & 8', ['dray', 'julio']]);
  assert.deepEqual([rec['Most expensive dinner loss'].value, rec['Most expensive dinner loss'].holders[0].ids], ['$412.50', ['marcus', 'sean']]);
  assert.equal(records([year(2027, 0, {})]).every((r) => r.value == null && !r.holders.length), true);
});

// Checks the wording's logic against the real standings for every possible finish.
test('scenarios agree with the leaderboard for every possible final margin', () => {
  let checked = 0;
  for (let n = 0; n < 300; n++) {
    const pick = () => range(1, 18).filter(() => Math.random() < 0.25);
    const scores = { r1: play(r1, 18, { dray: pick(), marcus: pick() }), r2: play(r2, 18, { dray: pick(), julio: pick() }) };
    const played = Math.floor(Math.random() * 18);
    scores.r3 = play(r3, played, { dray: range(1, played).filter(() => Math.random() < 0.2), sean: range(1, played).filter(() => Math.random() < 0.2) });
    const s = scenarios(year(2027, 2, scores));
    assert.equal(s.stage, 'final');
    for (let k = 0; k < 4; k++) { // finish the round at random, then compare
      const end = play(r3, 18, { dray: range(1, 18).filter(() => Math.random() < 0.3), sean: range(1, 18).filter(() => Math.random() < 0.3) });
      for (const id in end) for (let h = 1; h <= played; h++) end[id][h] = scores.r3[id][h];
      const st = computeStandings(year(2027, 3, { ...scores, r3: end }).edition, { ...scores, r3: end });
      const lead = st.rows[0], level = st.rows.filter((r) => r.points === lead.points && r.differential === lead.differential).map((r) => r.player.id);
      const m = st.results[2].differential;
      for (const p of s.players) {
        const top = level.includes(p.player.id);
        if (top) assert.ok(p.alive, `${p.player.id} won from "eliminated" at ${m}`);
        if (p.clinched) assert.deepEqual(level, [p.player.id]);
        if (top && level.length === 1) assert.ok(p.win);
        if (top && level.length > 1) assert.ok(p.ties.length);
        checked++;
      }
    }
  }
  assert.ok(checked > 4000);
});

test('scenario wording', () => {
  // Dray 2 pts +4, Julio 1 pt +1, Marcus 1 pt -1, Sean 0 pts -4. Last round: Dray & Marcus v Sean & Julio.
  const s = scenarios(year(2027, 2, { r1: play(r1, 18, { dray: [1, 2, 3], marcus: [4] }), r2: play(r2, 18, { dray: [1, 2], julio: [3] }) }));
  const by = Object.fromEntries(s.players.map((p) => [p.player.id, p]));
  assert.deepEqual(s.st.rows.map((r) => [r.player.id, r.points, r.differential]).slice(0, 2), [['dray', 2, 3], ['julio', 1, 1]]);
  assert.equal(by.dray.win, 'Dray & Marcus win or tie');
  assert.equal(by.julio.win, 'Sean & Julio win by 2 or more');
  assert.deepEqual(by.julio.ties, [{ who: 'Dray', when: 'Sean & Julio win by exactly 1 hole' }]);
  assert.equal(by.sean.alive, false);
  const early = scenarios(year(2027, 1, { r1: play(r1, 18, { dray: [1] }) }));
  assert.deepEqual([early.stage, early.alive.length], ['early', 4]);
});

test('the ledger always balances to the cent', () => {
  assert.deepEqual(splitCents(1000, 3), [334, 333, 333]);
  const x = settle([{ payer: 'dray', cents: 40000, shares: ['marcus', 'sean'] }, { payer: 'sean', cents: 1000, shares: ['dray', 'julio', 'sean'] }]);
  assert.equal(Object.values(x.balance).reduce((a, b) => a + b, 0), 0);
  assert.deepEqual(x.balance, { dray: 39666, marcus: -20000, sean: -19333, julio: -333 });
  const paid = x.transfers.map((t) => ({ payer: t.from, cents: t.cents, shares: [t.to], category: 'payment' }));
  assert.deepEqual(settle([{ payer: 'dray', cents: 40000, shares: ['marcus', 'sean'] }, { payer: 'sean', cents: 1000, shares: ['dray', 'julio', 'sean'] }, ...paid]).transfers, []);
  assert.deepEqual([money(41250), money(4000), money(-5)], ['$412.50', '$40', '−$0.05']);
});

test('every update and delete in the database file has a WHERE, which Supabase insists on', () => {
  const sql = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '');
  const found = [...sql.matchAll(/\b(?:update sgc\.|delete from sgc\.)[^;$]*/g)].map((m) => m[0]);
  assert.ok(found.length > 9);
  for (const statement of found) assert.match(statement, /\bwhere\b/, statement);
});

test('side-game winnings work themselves out once a round is final', () => {
  const e = structuredClone(seedEdition), ids = ['marcus', 'sean', 'dray', 'julio'], [r1, r2, r3] = e.rounds;
  const par = (r, change = {}) => Object.fromEntries(ids.map((id) => [id, Object.fromEntries(r.course.pars.map((p, i) => [i + 1, p + (change[id]?.[i + 1] ?? 0)]))]));
  for (const r of [r2]) for (const id of ids) r.strokes[id] = 0;
  r3.games.find((g) => g.id === 'birdies').stake = 1000;
  const scores = { r1: par(r1), r2: par(r2, { sean: { 3: -1 }, dray: { 4: -1 } }), r3: par(r3, { julio: { 1: -1, 2: -1 }, marcus: { 5: -1 } }) };
  const side = { r1: { dist: { dray: { 16: 60 }, sean: { 16: 60 }, julio: { 16: 90 } } }, r3: { dist: { marcus: { 17: 30 } } } };
  assert.deepEqual(winnings({ edition: e, scores, side }), []); // nothing is final yet
  e.rounds.forEach((r) => { r.final = true; });
  const all = winnings({ edition: e, scores, side }), got = (r, note) => all.filter((x) => x.round_id === r && x.note.startsWith(note)).map((x) => [x.payer, x.cents, x.shares.length]);
  assert.deepEqual(got('r1', 'Closest').sort(), [['dray', 1000, 2], ['sean', 1000, 2]]); // a tie shares $10 from each of the other two
  assert.deepEqual(got('r2', 'Net skins').sort(), [['dray', 600, 3], ['sean', 1800, 3]]); // holes 1 and 2 carried over to Sean's
  assert.deepEqual(got('r3', 'Closest'), [['marcus', 3000, 3]]);
  assert.deepEqual(got('r3', 'Birdie').sort(), [['julio', 2666, 4], ['marcus', 1334, 4]]); // two of three birdies in a $40 pool, odd cent to the first listed
  const { balance } = settle(all);
  assert.equal(Object.values(balance).reduce((a, b) => a + b, 0), 0);
  assert.ok(Math.abs(balance.sean - (1000 + 1800 - 200 - 1000 - 1000)) <= 1); // the pool did not split evenly
});
