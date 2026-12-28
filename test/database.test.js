// Runs supabase/schema.sql for real. Needs a throwaway database whose name contains "test":
//   TEST_DATABASE_URL=postgresql://... npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { serve, setup } from '../dev/server.js';

const url = process.env.TEST_DATABASE_URL;
const api = process.env.TEST_API_URL; // optional: a real PostgREST in front of the same database
const opts = { skip: url ? false : 'TEST_DATABASE_URL is not set' };
let server, base, db;
const tok = {};

async function call(fn, args = {}, as) {
  const res = await fetch(`${base}/rpc/sgc_${fn}`, { method: 'POST', body: JSON.stringify(fn === 'login' ? args : { token: tok[as] ?? null, ...args }), headers: { 'Content-Type': 'application/json' } });
  assert.equal(res.status, 200, `${fn}: ${res.status} ${res.status === 200 ? '' : await res.clone().text()}`);
  return res.json();
}
const op = (value, extra = {}) => ({ id: Math.random().toString(36), roundId: 'r1', playerId: 'dray', hole: 1, kind: 'gross', value, at: Date.now(), ...extra });
const send = (ops, as = 'scorer', sent_at = Date.now()) => call('save', { edition_id: '2027', sent_at, ops }, as);
const state = (as) => call('state', {}, as);
const get = (entries, ...key) => entries.find((e) => key.every((k, i) => e[i] === k))?.[4];
const save = (edition, version, as = 'admin') => call('save_edition', { edition, version }, as);
const finalize = (round_id, final, as) => call('finalize', { edition_id: '2027', round_id, final }, as);
const fillRound = (r) => r.teams.flat().flatMap((playerId) => Array.from({ length: 18 }, (_, i) => op(5, { roundId: r.id, playerId, hole: i + 1 })));

before(async () => {
  if (!url) return;
  db = new pg.Client(url);
  await db.connect();
  assert.match((await db.query('select current_database() d')).rows[0].d, /test/, 'refusing to wipe a database without "test" in its name');
  await db.query('drop schema if exists sgc cascade; drop schema if exists storage cascade; drop schema public cascade; create schema public; grant usage on schema public to public');
  await setup(url);
  if (api) { await db.query("notify pgrst, 'reload schema'"); await new Promise((ok) => setTimeout(ok, 1500)); base = api; }
  else { server = await serve(url, 0); base = `http://127.0.0.1:${server.address().port}/rest/v1`; }
  for (const [as, code] of [['scorer', 'golfers'], ['admin', 'chairman1']]) tok[as] = (await call('login', { who: 'Dray', code })).token;
});
after(async () => { server?.closeAllConnections(); server?.close(); await db?.end(); });

test('running the setup script twice changes nothing', opts, async () => {
  await send([op(5)]);
  const was = await state();
  await db.query(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
  assert.deepEqual(await state(), was);
});

test('the public role can reach the functions and nothing else', opts, async () => {
  await db.query('begin; set local role anon');
  for (const sql of ['select * from sgc.entries', 'select * from sgc.ledger', 'select * from sgc.passcodes', "select sgc.set_passcodes('aaaaaaa', 'bbbbbbbbb')", "select sgc.me('x')"]) {
    await db.query('savepoint s');
    await assert.rejects(db.query(sql), /permission denied/);
    await db.query('rollback to s');
  }
  await db.query('rollback');
});

test('anyone can read, only signed-in golfers can score', opts, async () => {
  assert.equal((await state()).edition.id, '2027');
  assert.equal((await send([op(5)], 'nobody')).status, 401);
  tok.forged = 'f'.repeat(64);
  assert.equal((await send([op(5)], 'forged')).status, 401);
  assert.equal(get((await send([op(5)])).entries, 'r1', 'dray', 1, 'gross'), 5);
});

test('an unchanged tournament answers in a few bytes', opts, async () => {
  const { rev } = await state();
  assert.deepEqual(await call('state', { known: rev }), { rev, extra: 1, same: true, me: null });
  await send([op(6)]);
  assert.ok((await call('state', { known: rev })).edition);
});

test('a late offline entry does not overwrite a newer one, and says who has it', opts, async () => {
  const now = Date.now();
  await send([op(6, { hole: 2, at: now })]);
  const late = await send([op(9, { hole: 2, at: now - 60e3 })]);
  const { status, value, by } = late.results[0];
  assert.deepEqual([status, value, by], ['superseded', 6, 'Dray']);
  assert.equal(get(late.entries, 'r1', 'dray', 2, 'gross'), 6);
});

test('a phone with a wrong clock still orders correctly', opts, async () => {
  const skew = 3600e3, now = Date.now();
  await send([op(4, { hole: 3, at: now + skew - 5000 })], 'scorer', now + skew);
  assert.equal(get((await send([op(5, { hole: 3 })])).entries, 'r1', 'dray', 3, 'gross'), 5);
});

test('bad entries are refused one by one, good ones in the batch are kept', opts, async () => {
  const bad = [op(0), op(21), op('x'), op(4.5), op(4, { hole: 19 }), op(4, { playerId: 'x' }), op(4, { roundId: 'r9' }), op(4, { kind: 'chips' }), op(10, { kind: 'putts' }), op(2, { kind: 'bunker' }), op(4, { at: null })];
  const r = await send([...bad, op(7, { hole: 4 })]);
  assert.deepEqual(r.results.map((x) => x.status), [...bad.map(() => 'rejected'), 'saved']);
  assert.equal(get((await send([op(null, { hole: 4 })])).entries, 'r1', 'dray', 4, 'gross'), undefined);
});

test('side games are kept apart from gross scores', opts, async () => {
  const r = await send([op(2, { hole: 5, kind: 'putts' }), op(1, { hole: 5, kind: 'bunker' }), op(140, { hole: 16, kind: 'dist' })]);
  assert.ok(r.results.every((x) => x.status === 'saved'));
  assert.deepEqual([get(r.entries, 'r1', 'dray', 5, 'putts'), get(r.entries, 'r1', 'dray', 16, 'dist'), get(r.entries, 'r1', 'dray', 5, 'gross')], [2, 140, undefined]);
});

test('only the administrator can edit, and stale or broken edits are refused', opts, async () => {
  const { edition, version } = await state();
  assert.equal((await save(edition, version, 'scorer')).status, 403);
  assert.equal((await save(edition, version, 'nobody')).status, 401);
  edition.players[0].index = 6.4;
  assert.equal((await save(edition, version)).version, version + 1);
  assert.equal((await save(edition, version)).status, 409);
  assert.equal((await call('log', { edition_id: '2027' }, 'admin')).log[0].note, 'Handicaps or strokes changed after play began');
  const broken = structuredClone(edition);
  broken.rounds[0].course.si[0] = 2;
  assert.match((await save(broken, version + 1)).error, /stroke indices/);
  broken.rounds = 'x';
  assert.equal((await save(broken, version + 1)).status, 400);
});

test('players with scores cannot be dropped from a pairing', opts, async () => {
  const { edition, version } = await state();
  edition.players.push({ id: 'guest', name: 'Guest', short: 'Guest', index: 10 });
  edition.rounds[0].teams[0][0] = 'guest';
  edition.rounds[0].strokes.guest = 4;
  assert.match((await save(edition, version)).error, /already has scores/);
});

test('dinner can be recorded by any golfer, but not a stranger', opts, async () => {
  const args = { edition_id: '2027', round_id: 'r1', putting_winner: null, dinner: { venue: 'Somewhere', paid: true, drinks: true } };
  assert.equal((await call('extras', args)).status, 401);
  assert.equal((await call('extras', args, 'scorer')).ok, true);
  assert.deepEqual((await state()).edition.rounds[0].dinner, args.dinner);
});

test('finalize needs all 72 scores, closes the round, and only the administrator reopens it', opts, async () => {
  assert.match((await finalize('r1', true, 'scorer')).error, /of 72 scores/);
  await send(fillRound((await state()).edition.rounds[0]));
  assert.equal((await finalize('r1', true, 'nobody')).status, 401);
  assert.equal((await finalize('r1', true, 'scorer')).ok, true);
  assert.match((await send([op(3)], 'admin')).results[0].reason, /finalized/);
  const { edition, version } = await state();
  edition.rounds[0].strokes.dray = 12;
  assert.match((await save(edition, version)).error, /Reopen it/);
  assert.equal((await finalize('r1', false, 'scorer')).status, 403);
  assert.equal((await finalize('r1', false, 'admin')).ok, true);
  assert.equal((await send([op(5)])).results[0].status, 'saved');
  const { log } = await call('log', { edition_id: '2027' }, 'admin');
  assert.ok(log.some((l) => l.note === 'Round finalized') && log.some((l) => l.note === 'Round reopened' && l.by === 'Dray'));
  assert.equal((await call('log', { edition_id: '2027' }, 'scorer')).status, 403);
});

test('the champion stays blank until every round is final', opts, async () => {
  let { edition, version } = await state();
  edition.championId = 'dray';
  assert.match((await save(edition, version)).error, /must be finalized/);
  await send(edition.rounds.flatMap(fillRound));
  for (const r of edition.rounds) assert.equal((await finalize(r.id, true, 'scorer')).ok, true);
  ({ edition, version } = await state());
  edition.championId = 'dray';
  assert.ok((await save(edition, version)).version);
  assert.match((await finalize('r1', false, 'admin')).error, /Clear the confirmed champion/);
});

test('a new edition starts clean and leaves the old one alone', opts, async () => {
  const old = await state();
  assert.equal((await call('new_edition', { copy_from: '2027', year: 2028 }, 'scorer')).status, 403);
  assert.equal((await call('new_edition', { copy_from: '2027', year: 2028 }, 'admin')).id, '2028');
  assert.equal((await call('new_edition', { copy_from: '2027', year: 2028 }, 'admin')).status, 409);
  await call('site', { edition_id: '2028' }, 'admin');
  const now = await state();
  assert.deepEqual([now.edition.id, now.edition.championId, now.entries, now.edition.rounds.map((r) => [r.id, r.final])], ['2028', null, [], [['r1', false], ['r2', false], ['r3', false]]]);
  assert.ok((await save(now.edition, now.version)).version, 'a fresh edition with blank dates can be saved');
  const past = (await call('history')).editions.find((e) => e.edition.id === '2027');
  assert.deepEqual([past.edition, past.entries], [old.edition, old.entries]);
});

const asAnon = async (sql, args) => {
  await db.query('begin; set local role anon');
  try { const r = await db.query(sql, args); await db.query('commit'); return r.rowCount; } catch (err) { await db.query('rollback'); throw err; }
};
const add = (name) => asAnon("insert into storage.objects (bucket_id, name) values ('sgc-media', $1)", [name]);
const drop = (name) => asAnon("delete from storage.objects where bucket_id = 'sgc-media' and name = $1", [name]);

test('photos: storage accepts only files a golfer reserved, and only until they are published', opts, async () => {
  const ask = { edition_id: '2027', round_id: 'r1', mime: 'image/jpeg', caption: 'First tee', gallery: true };
  assert.equal((await call('media_add', ask)).status, 401);
  assert.equal((await call('media_add', { ...ask, mime: 'text/html' }, 'scorer')).status, 400);
  assert.equal((await call('media_add', { ...ask, gallery: false }, 'scorer')).status, 403);
  await assert.rejects(add('made-up.jpg'), /row-level security/);
  const { name } = await call('media_add', ask, 'scorer');
  const shown = async () => (await call('history')).editions.find((e) => e.edition.id === '2027').media;
  assert.deepEqual(await shown(), []);
  assert.equal(await add(name), 1);
  await call('media_done', { name }, 'scorer');
  assert.deepEqual(await shown(), [{ name, round_id: 'r1', mime: 'image/jpeg', caption: 'First tee', by: 'Dray' }]);
  assert.equal(await drop(name), 0, 'a published file cannot be deleted by a stranger');
  tok.sean = (await call('login', { who: 'Sean', code: 'golfers' })).token;
  assert.equal((await call('media_remove', { name }, 'sean')).status, 403);
  assert.equal((await call('media_remove', { name }, 'scorer')).ok, true);
  assert.equal(await drop(name), 1);
  assert.deepEqual(await shown(), []);
  await assert.rejects(add(name), /row-level security/);
});

test('the ledger is for golfers only, and checks what it is given', opts, async () => {
  const x = { edition_id: '2027', round_id: null, category: 'lodging', note: 'Rooms', cents: 120000, payer: 'dray', shares: ['dray', 'sean', 'marcus', 'julio'] };
  assert.equal((await call('ledger')).status, 401);
  assert.equal((await call('ledger_add', x)).status, 401);
  for (const bad of [{ cents: 0 }, { cents: null }, { payer: 'x' }, { shares: [] }, { shares: ['dray', 'dray'] }, { shares: ['x'] }, { shares: {} }, { category: 'bribes' }, { round_id: 'r9' }]) assert.ok((await call('ledger_add', { ...x, ...bad }, 'scorer')).error, JSON.stringify(bad));
  assert.equal((await call('ledger_add', x, 'scorer')).ok, true);
  const [e] = (await call('ledger', {}, 'scorer')).entries;
  assert.deepEqual([e.cents, e.payer, e.shares, e.by], [120000, 'dray', x.shares, 'Dray']);
  assert.equal((await call('ledger_remove', { id: e.id }, 'scorer')).ok, true);
  assert.deepEqual((await call('ledger', {}, 'scorer')).entries, []);
  assert.match((await call('log', { edition_id: '2027' }, 'admin')).log[0].note, /Rooms, \$1200\.00/);
});

test('a private tournament shows nothing without a passcode', opts, async () => {
  await call('site', { private: true }, 'admin');
  for (const fn of ['state', 'history']) assert.deepEqual(Object.keys(await call(fn)).sort(), ['error', 'status']);
  assert.ok((await state('scorer')).edition);
  await call('site', { private: false }, 'admin');
});

test('signing out ends the session; new passcodes sign everyone out', opts, async () => {
  tok.temp = (await call('login', { who: 'Sean', code: 'golfers' })).token;
  await call('logout', {}, 'temp');
  assert.equal((await send([op(5)], 'temp')).status, 401);
  assert.ok((await call('export', {}, 'admin')).entries.length > 200);
  await db.query("select sgc.set_passcodes('golfers2', 'chairman2')");
  assert.equal((await call('export', {}, 'admin')).status, 401);
});

test('one shared passcode replaces the pair and opens everything', opts, async () => {
  await assert.rejects(db.query("select sgc.set_passcode('short')"), /at least 6/);
  await db.query("select sgc.set_passcode('sharedcode')");
  assert.equal((await call('login', { who: 'Sean', code: 'golfers2' })).status, 401);
  const { token, me } = await call('login', { who: 'Julio', code: 'sharedcode' });
  assert.deepEqual(me, { who: 'Julio', role: 'admin' });
  tok.shared = token;
  assert.ok((await call('export', {}, 'shared')).editions.length);
  assert.ok((await call('ledger', {}, 'shared')).entries);
  await db.query('delete from sgc.login_fails');
});

test('wrong passcodes are throttled', opts, async () => {
  for (let i = 0; i < 10; i++) assert.equal((await call('login', { who: 'X', code: 'nope' })).status, 401);
  assert.equal((await call('login', { who: 'X', code: 'sharedcode' })).status, 429);
});
