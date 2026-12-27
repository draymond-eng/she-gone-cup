import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeRound } from '../js/scoring.js';
import { seedEdition } from '../js/seed.js';
import { birdies, closest, feet, sandies, skins, snake } from '../js/sidegames.js';

const [red, bone, black] = seedEdition.rounds;
const even = { ...bone, strokes: { dray: 0, sean: 0, marcus: 0, julio: 0 } };
const all = (round, fn) => Object.fromEntries(round.teams.flat().map((id) => [id, Object.fromEntries(round.course.pars.map((par, i) => [i + 1, fn(id, i + 1, par)]))]));

test('snake: the last to finish a hole takes it, and it moves on', () => {
  const putts = { dray: { 1: 2, 3: 3, 9: 4 }, sean: { 3: 3 }, julio: { 9: 3 } };
  const x = snake(red, { putts, last: { sean: { 3: 1 }, dray: { 9: 1 }, marcus: { 9: 1 } } });
  assert.deepEqual(x.takes.map((t) => [t.hole, t.player]), [[3, 'sean'], [9, 'dray']]);
  assert.equal(x.holder, 'dray');
  assert.deepEqual([x.count, x.putts.dray], [{ dray: 2, julio: 1, marcus: 0, sean: 1 }, 9]);
  assert.equal(snake(red).holder, null);
  assert.deepEqual(snake(red, { putts }).unclear.on, ['dray', 'julio']);
  assert.equal(snake(red, { putts: { sean: { 4: 3 } } }).holder, 'sean');
});

test('skins: ties carry, a unique winner takes them all, leftovers are void', () => {
  const s = all(even, (id, hole, par) => (id === 'julio' && hole === 3 ? par - 1 : id === 'sean' && hole === 4 ? par - 1 : par));
  const x = skins(even, computeRound(even, s));
  assert.deepEqual(x.won, [{ hole: 3, player: 'julio', skins: 3 }, { hole: 4, player: 'sean', skins: 1 }]);
  assert.deepEqual([x.count.julio, x.carry, x.winners], [3, 14, ['julio']]);
});

test('skins use net scores and wait for holes in order', () => {
  const s = all(bone, () => 5); // Bone Valley 5 (SI 1): Julio gets two strokes, so wins it alone
  assert.ok(skins(bone, computeRound(bone, s)).won.some((w) => w.hole === 5 && w.player === 'julio'));
  delete s.dray[1];
  assert.deepEqual(skins(bone, computeRound(bone, s)).won, []);
});

test('closest to the pin and greenie', () => {
  const s = all(black, (_, __, par) => par);
  assert.deepEqual(closest(black, computeRound(black, s), { dist: { dray: { 17: 100 }, sean: { 17: 90 }, julio: { 17: 90 } } }, 17).winners, ['sean', 'julio']);
  assert.deepEqual(closest(black, computeRound(black, s), {}, 17).winners, []);
  const g = all(bone, (id, _, par) => (id === 'marcus' ? par + 1 : par));
  const dist = { marcus: { 12: 20 }, dray: { 12: 140 } };
  assert.deepEqual(closest(bone, computeRound(bone, g), { dist }, 12, true).winners, ['dray']);
  delete g.dray[12];
  assert.deepEqual(closest(bone, computeRound(bone, g), { dist }, 12, true).winners, []);
  assert.deepEqual([feet(140), feet(24), feet(0), feet(7)], ['11 ft 8 in', '2 ft', '0 in', '7 in']);
});

test('sandies need par or better; eagles are not birdies', () => {
  const s = all(red, (id, hole, par) => (hole === 2 ? par - (id === 'dray' ? 2 : 1) : par + 1));
  const x = sandies(red, computeRound(red, s), { bunker: { dray: { 2: 1, 5: 1 }, sean: { 4: 1 } } });
  assert.deepEqual([x.count, x.winners], [{ dray: 1, julio: 0, marcus: 0, sean: 0 }, ['dray']]);
  assert.deepEqual(birdies(red, computeRound(red, s)), { count: { dray: 0, julio: 1, marcus: 1, sean: 1 }, total: 3 });
  assert.deepEqual(sandies(red, computeRound(red, s), {}).winners, []);
});
