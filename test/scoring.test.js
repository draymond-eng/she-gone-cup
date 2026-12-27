import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { computeRound, computeStandings, matchStrokes, netScore, strokesOnHole } from '../js/scoring.js';
import { seedEdition } from '../js/seed.js';
import { roundScore, standings } from './reference/scoring.mjs';
import { validateEdition } from '../js/validate.js';

const [red, bone, black] = seedEdition.rounds;

/** Gross scores that give each hole the wanted winner: 0, 1 or 'h'. */
function play(round, pattern) {
  const scores = {};
  pattern.forEach((w, i) => {
    const hole = i + 1, si = round.course.si[i];
    round.teams.forEach((team, side) => team.forEach((id) => {
      const net = w === 'h' || w === side ? 4 : 5;
      (scores[id] ??= {})[hole] = net + strokesOnHole(round.strokes[id], si);
    }));
  });
  return scores;
}
const fill = (n, v) => Array(n).fill(v);

test('the seeded tournament is valid', () => assert.deepEqual(validateEdition(seedEdition), []));

test('Julio gets two strokes on Red holes 2 and 15 and one everywhere else', () => {
  const got = red.course.si.map((si) => strokesOnHole(20, si));
  assert.deepEqual(got.flatMap((n, i) => (n === 2 ? [i + 1] : [])), [2, 15]);
  assert.ok(got.every((n) => n === 1 || n === 2));
});

test('every player receives exactly their match strokes on every course', () => {
  for (const r of [red, bone, black]) for (const [id, n] of Object.entries(r.strokes)) {
    assert.equal(r.course.si.reduce((a, si) => a + strokesOnHole(n, si), 0), n, `${r.id} ${id}`);
  }
});

test('the example in the brief: Red hole 2 is halved with every net a 4', () => {
  const res = computeRound(red, { dray: { 2: 5 }, julio: { 2: 6 }, marcus: { 2: 4 }, sean: { 2: 5 } });
  const h = res.holes[1];
  assert.deepEqual(h.net, { dray: 4, julio: 4, marcus: 4, sean: 4 });
  assert.deepEqual(h.strokes, { dray: 1, julio: 2, marcus: 0, sean: 1 });
  assert.equal(h.winner, 'half');
  assert.equal(netScore(6, 20, 2), 4);
});

test('calculated match strokes reproduce the tournament table', () => {
  for (const r of [red, bone, black]) assert.deepEqual(matchStrokes(seedEdition.players, r.course), r.strokes);
});

test('the USGA rounding order would give different strokes on Red and Bone Valley', () => {
  const whs = (r) => matchStrokes(seedEdition.players, r.course, 100, 'whs');
  assert.deepEqual(whs(red), { marcus: 0, sean: 5, dray: 12, julio: 20 });
  assert.deepEqual(whs(bone), { ...bone.strokes, sean: 5 });
  assert.deepEqual(whs(black), black.strokes);
});

test('a hole is not awarded until all four scores are in', () => {
  const s = play(red, [0]);
  delete s.sean[1];
  const res = computeRound(red, s);
  assert.equal(res.holes[0].winner, null);
  assert.equal(res.played, 0);
});

test('3 & 2 stays the official result while later holes move the differential', () => {
  const p = [...fill(3, 0), ...fill(13, 'h')];
  let res = computeRound(red, play(red, p));
  assert.equal(res.official.text, '3 & 2');
  assert.deepEqual([res.official.winner, res.complete, res.differential], [0, false, 3]);
  res = computeRound(red, play(red, [...p, 1, 1]));
  assert.equal(res.official.text, '3 & 2');
  assert.deepEqual([res.complete, res.differential], [true, 1]);
  assert.deepEqual(res.dinner, { state: 'owed', team: 1 });
});

test('matches that reach the 18th: 1 UP, 2 UP and halved', () => {
  assert.equal(computeRound(red, play(red, [...fill(17, 'h'), 1])).official.text, '1 UP');
  assert.equal(computeRound(red, play(red, [0, ...fill(16, 'h'), 0])).official.text, '2 UP');
  // 1 up with one to play is not over; losing the last halves it.
  assert.equal(computeRound(red, play(red, [0, ...fill(16, 'h')])).official, null);
  const half = computeRound(red, play(red, [0, ...fill(16, 'h'), 1]));
  assert.equal(half.official.text, 'AS');
  assert.equal(half.dinner.state, 'putting');
  assert.deepEqual(computeRound({ ...red, puttingWinner: 0 }, play(red, [0, ...fill(16, 'h'), 1])).dinner, { state: 'owed', team: 1 });
});

test('a skipped hole is reported and the match stays at the last hole in order', () => {
  const s = play(red, fill(12, 0));
  for (const id of Object.keys(s)) delete s[id][4];
  const res = computeRound(red, s);
  assert.deepEqual(res.missing, [4]);
  assert.equal(res.official, null);
  assert.deepEqual([res.lead, res.through, res.remaining], [3, 3, 15]);
});

const done = { ...seedEdition, rounds: seedEdition.rounds.map((r) => ({ ...r, final: true })) };

test('points, signed differentials and ranking across three rounds', () => {
  const scores = {
    r1: play(red, [...fill(4, 0), ...fill(14, 'h')]), // Dray & Julio +4
    r2: play(bone, [1, 1, ...fill(16, 'h')]), // Marcus & Julio +2
    r3: play(black, fill(18, 'h')), // halved
  };
  const st = computeStandings(done, scores);
  assert.deepEqual(st.rows.map((r) => [r.player.id, r.points, r.differential, r.rank]), [
    ['julio', 2.5, 6, 1], ['dray', 1.5, 2, 2], ['marcus', 1.5, -2, 3], ['sean', 0.5, -6, 4]]);
  assert.ok(st.complete);
});

test('tiebreakers run in the configured order, ending with the putting contest', () => {
  const scores = { r1: play(red, fill(18, 'h')), r2: play(bone, fill(18, 'h')), r3: play(black, fill(18, 'h')) };
  let st = computeStandings(done, scores);
  assert.ok(st.rows.every((r) => r.rank === 1 && r.tiedRank));
  st = computeStandings({ ...done, puttingOrder: ['sean', 'dray', 'julio', 'marcus'] }, scores);
  assert.deepEqual(st.rows.map((r) => r.player.id), ['sean', 'dray', 'julio', 'marcus']);
  scores.r1.marcus[1] += 3; // a worse net total, but the same best ball
  st = computeStandings(done, scores);
  assert.deepEqual([st.rows[3].player.id, st.rows[3].rank], ['marcus', 4]);
});

test('validation catches broken course and pairing data', () => {
  const change = (fn) => { const e = structuredClone(seedEdition); fn(e); return validateEdition(e).join(' '); };
  assert.match(change((e) => { e.rounds[0].course.si[0] = 5; }), /stroke indices/);
  assert.match(change((e) => { e.rounds[0].course.pars[0] = 5; }), /add up to 73/);
  assert.match(change((e) => { e.rounds[0].teams[0][0] = 'sean'; }), /four different players/);
});

test('only finalized rounds count officially; rounds in play are provisional', () => {
  const scores = { r1: play(red, fill(18, 0)) };
  assert.ok(computeStandings(seedEdition, scores).rows.every((r) => r.points === 0 && r.differential === 0));
  const now = computeStandings(seedEdition, scores, { provisional: true });
  assert.deepEqual([now.rows[0].points, now.rows[0].differential], [1, 18]);
});

test('agrees with the reference scoring file on thousands of random rounds', () => {
  const data = JSON.parse(readFileSync(new URL('./reference/tournament-2027.json', import.meta.url)));
  // Changed since the handoff: Sean now plays off a 10.0 index, which gives 4 strokes on every course.
  data.rounds.forEach((ref) => { ref.matchStrokes.sean = 4; });
  data.rounds.forEach((ref, i) => {
    const mine = seedEdition.rounds[i], course = data.courses.find((c) => c.id === ref.courseId);
    assert.deepEqual([mine.teams, mine.strokes, mine.course.pars, mine.course.si, `${mine.date}T${mine.time}:00-05:00`],
      [[ref.teamA, ref.teamB], ref.matchStrokes, course.holes.map((h) => h.par), course.holes.map((h) => h.strokeIndex), ref.teeTime]);
  });
  for (let n = 0; n < 3000; n++) {
    const all = {}, finished = [];
    data.rounds.forEach((ref) => {
      const course = data.courses.find((c) => c.id === ref.courseId), byHole = {}, mine = (all[ref.id] = {});
      const holes = n % 3 ? 18 : Math.floor(Math.random() * 19), skip = n % 5 ? 0 : 1 + Math.floor(Math.random() * 18);
      for (const h of course.holes.slice(0, holes)) for (const p of data.players) {
        if (h.number === skip) continue;
        const g = h.par + Math.floor(Math.random() * 4) - 1 + (ref.matchStrokes[p.id] > 9 && Math.random() < 0.7 ? 1 : 0);
        ((byHole[h.number] ??= {})[p.id] = g); ((mine[p.id] ??= {})[h.number] = g);
      }
      const want = roundScore(course, ref, byHole), got = computeRound(seedEdition.rounds.find((r) => r.id === ref.id), mine);
      const side = { A: 0, B: 1, tie: 'half' };
      assert.deepEqual([got.through, got.lead, got.complete, got.official && [got.official.winner, got.official.text, got.official.hole]],
        [want.through, want.margin, want.complete, want.official && [side[want.official.winner], want.official.result, want.official.clinchedAt]]);
      if (want.complete) finished.push({ round: ref, result: want });
    });
    const edition = { ...seedEdition, rounds: seedEdition.rounds.map((r) => ({ ...r, final: finished.some((f) => f.round.id === r.id) })) };
    const table = (rows, id) => Object.fromEntries(rows.map((r) => [id(r), [r.rank, r.points, r.differential, r.net]]));
    assert.deepEqual(table(computeStandings(edition, all).rows, (r) => r.player.id), table(standings(data.players, finished), (r) => r.id));
  }
});
