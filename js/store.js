// Shared state and offline sync.
//
// An entry goes into the outbox (localStorage) the moment it is tapped, and leaves only when
// the database has answered for it. What people see is shared entries with the outbox on top.
import { SUPABASE_KEY, SUPABASE_URL } from './config.js';
import { seedEdition } from './seed.js';

const local = ['localhost', '127.0.0.1'].includes(location.hostname); // dev/server.js
const base = local ? location.origin : SUPABASE_URL.replace(/\/$/, '');
export const connected = Boolean(base);

const KEY = { state: 'sgc.state', history: 'sgc.history', outbox: 'sgc.outbox', refused: 'sgc.refused', token: 'sgc.token', ledger: 'sgc.ledger' };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

export const store = {
  // { rev, edition, version, entries, private, me }
  state: connected ? load(KEY.state, null) : { rev: 0, extra: 0, edition: seedEdition, version: 1, entries: [], private: false, me: null },
  history: connected ? load(KEY.history, null) : null, // { extra, editions: [{ edition, version, entries, media }] }
  ledger: connected ? load(KEY.ledger, null) : null, // golfers only: { extra, entries }
  online: navigator.onLine,
  needsSignIn: false,
  locked: false, // the tournament is private and nobody is signed in here
};
const listeners = new Set();
export const subscribe = (fn) => listeners.add(fn);
const emit = () => listeners.forEach((fn) => fn());

export const outbox = () => load(KEY.outbox, {});
export const refused = () => load(KEY.refused, []);
export const clearRefused = () => { save(KEY.refused, []); emit(); };

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
/** Calls a database function. Every one takes the session token and checks it. */
export async function api(fn, args = {}, wait = 12e3) {
  let res;
  try {
    res = await fetch(`${base}/rest/v1/rpc/sgc_${fn}`, {
      method: 'POST', body: JSON.stringify(fn === 'login' ? args : { token: load(KEY.token, null), ...args }),
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY }, signal: AbortSignal.timeout(wait),
    });
  } catch {
    setOnline(false);
    throw new ApiError(0, 'No connection. Try again when you have signal.');
  }
  setOnline(true);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new ApiError(res.status, 'The database is not answering properly. Try again shortly.');
  if (data.error) throw new ApiError(data.status, data.error);
  return data;
}
function setOnline(v) { if (store.online !== v) { store.online = v; emit(); } }

/** Turns stored rows into { scores, side }, as the scoring engine and side games expect them. */
export function unpack(entries) {
  const scores = {}, side = {};
  for (const [round, player, hole, kind, value] of entries) put(scores, side, { roundId: round, playerId: player, hole, kind, value });
  return { scores, side };
}
function put(scores, side, { roundId, playerId, hole, kind, value }) {
  const at = kind === 'gross' ? (scores[roundId] ??= {}) : ((side[roundId] ??= {})[kind] ??= {});
  const p = at[playerId] ??= {};
  if (value == null) delete p[hole]; else p[hole] = value;
}
/** The current edition's entries with unsent ones applied. */
export function live() {
  const out = unpack(store.state.entries);
  for (const op of Object.values(outbox())) if (op.editionId === store.state.edition.id) put(out.scores, out.side, op);
  return out;
}

let flushTimer;
export function setEntry(roundId, playerId, hole, kind, value) {
  const editionId = store.state.edition.id;
  const box = outbox();
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  box[[editionId, roundId, playerId, hole, kind].join('|')] = { id, editionId, roundId, playerId, hole, kind, value, at: Date.now() };
  save(KEY.outbox, box);
  emit();
  clearTimeout(flushTimer);
  flushTimer = setTimeout(sync, 500); // let quick +/+ taps settle into one entry
}

// One request at a time, so an older answer can never land on top of a newer one.
let queue = Promise.resolve();
const serial = (fn) => (queue = queue.then(fn, fn));

export const sync = () => serial(async () => {
  if (!connected) return;
  try {
    await flush();
    const next = await api('state', { known: store.state?.rev ?? null });
    const was = JSON.stringify(store.state);
    store.locked = false;
    store.state = next.same ? { ...store.state, extra: next.extra, me: next.me } : next;
    if (next.me) store.needsSignIn = false;
    if (JSON.stringify(store.state) !== was) { save(KEY.state, store.state); emit(); }
    if (store.wantsExtras) await loadExtras();
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
    if (err.status === 401 && !store.locked) { // made private since this phone last looked
      store.locked = true; store.state = null; store.history = null;
      localStorage.removeItem(KEY.state); localStorage.removeItem(KEY.history); dropLedger();
      emit();
    }
  }
});

async function flush() {
  const all = Object.values(outbox());
  if (!all.length || store.needsSignIn) return;
  const editionId = all[0].editionId;
  const ops = all.filter((o) => o.editionId === editionId);
  let out;
  try {
    out = await api('save', { edition_id: editionId, sent_at: Date.now(), ops });
  } catch (err) {
    if (err.status === 401) { store.needsSignIn = true; emit(); return; }
    throw err;
  }
  const answers = new Map(out.results.map((r) => [r.id, r]));
  const lost = [];
  const box = outbox(); // re-read: more taps may have landed while we were waiting
  for (const [k, op] of Object.entries(box)) {
    const r = answers.get(op.id);
    if (!r) continue;
    if (r.status === 'rejected') lost.push({ ...op, reason: r.reason });
    // Someone entered a newer score for the same hole: theirs stands, but say so.
    if (r.status === 'superseded' && r.value !== op.value) lost.push({ ...op, reason: `Kept the newer entry from ${r.by}: ${r.value ?? 'cleared'}.` });
    delete box[k];
  }
  if (store.state?.edition.id === editionId) { store.state.entries = out.entries; save(KEY.state, store.state); }
  save(KEY.outbox, box);
  if (lost.length) save(KEY.refused, [...refused(), ...lost]);
  emit();
}

/** Past years, photos and the ledger: only for pages that show them, and only when they have changed. */
async function loadExtras() {
  const { extra, me } = store.state;
  let changed = false;
  if (store.history?.extra !== extra) { store.history = await api('history', {}, 30e3); save(KEY.history, store.history); changed = true; }
  if (me && store.ledger?.extra !== extra) { store.ledger = { extra, ...await api('ledger') }; save(KEY.ledger, store.ledger); changed = true; }
  if (changed) emit();
}
export function wantExtras(yes) { store.wantsExtras = yes; if (yes) return sync(); }
function dropLedger() { store.ledger = null; localStorage.removeItem(KEY.ledger); }

export async function signIn(who, code) {
  const { token, me } = await api('login', { who, code });
  save(KEY.token, token);
  store.needsSignIn = false;
  if (store.state) { store.state.me = me; save(KEY.state, store.state); }
  emit();
  await sync();
}
export async function signOut() {
  await api('logout');
  localStorage.removeItem(KEY.token);
  dropLedger();
  if (store.state) { store.state.me = null; save(KEY.state, store.state); }
  emit();
  await sync();
}

export const mediaUrl = (name) => `${base}/storage/v1/object/public/sgc-media/${name}`;
const storage = async (method, name, body) => {
  let res;
  try {
    res = await fetch(`${base}/storage/v1/object/sgc-media/${name}`, { method, body, signal: AbortSignal.timeout(10 * 60e3),
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, ...(body ? { 'Content-Type': body.type, 'cache-control': 'max-age=31536000' } : {}) } });
  } catch { throw new ApiError(0, 'The upload was interrupted. Try again when you have better signal.'); }
  if (!res.ok) throw new ApiError(res.status, 'The file could not be saved. Try again shortly.');
};
/** Reserve a name, send the file, publish it. Returns the name. */
export async function uploadMedia(blob, { roundId = null, caption = '', gallery = true } = {}) {
  const { name } = await api('media_add', { edition_id: store.state.edition.id, round_id: roundId, mime: blob.type, caption, gallery });
  await storage('POST', name, blob);
  await api('media_done', { name });
  return name;
}
export async function removeMedia(name) {
  await api('media_remove', { name });
  await storage('DELETE', name).catch(() => { /* already hidden everywhere; the file is just left behind */ });
}

export function start() {
  sync();
  addEventListener('online', sync);
  addEventListener('offline', () => setOnline(false));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  // A tiny "anything new?" question while the page is on screen.
  let busy = false;
  setInterval(async () => { if (document.hidden || busy) return; busy = true; try { await sync(); } finally { busy = false; } }, 4000);
}
