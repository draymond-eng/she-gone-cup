import { html } from './html.js';
import * as pages from './pages.js';
import { matchStrokes } from './scoring.js';
import { api, clearRefused, connected, live, mediaUrl, outbox, refused, removeMedia, setEntry, signIn, signOut, start, store, subscribe, sync, unpack, uploadMedia, wantExtras } from './store.js';
import { feet, GAMES } from './sidegames.js';
import { money } from './stats.js';
import { validateEdition } from './validate.js';
import * as views from './views.js';

const $ = (s) => document.querySelector(s);
const TABS = [['', 'Home'], ['rules', 'Rules', 'wide'], ['itinerary', 'Schedule'], ['score', 'Score'], ['leaderboard', 'Leaders'], ['stats', 'Statistics', 'wide'], ['photos', 'Photos', 'wide'], ['champions', 'Champions', 'wide'], ['more', 'More']];
const VIEWS = { '': views.home, itinerary: views.itinerary, score: views.score, leaderboard: views.leaderboard, games: views.games, rules: views.rules,
  stats: pages.stats, activity: pages.activity, scenarios: pages.scenarios, players: pages.players, photos: pages.photos, ledger: pages.ledger, champions: pages.champions, records: pages.records, more: pages.more };
const TITLES = { itinerary: 'Itinerary', score: 'Live scoring', leaderboard: 'Leaderboard', games: 'Side games', rules: 'Rules', stats: 'Statistics', activity: 'Activity', scenarios: 'What it takes', players: 'Players', photos: 'Photos', ledger: 'Ledger', champions: 'Hall of Champions', records: 'Records', more: 'More', admin: 'Administrator' };
// These also need past years, photos or the ledger.
const EXTRAS = ['players', 'photos', 'ledger', 'champions', 'records', 'admin'];

/** Every tournament, oldest first. The current one is always the live copy. */
function archives({ edition, scores, side }) {
  const past = store.history?.editions ?? [];
  const mine = past.find((x) => x.edition.id === edition.id);
  return [...past.filter((x) => x !== mine).map((x) => ({ edition: x.edition, ...unpack(x.entries), media: x.media })), { edition, scores, side, media: mine?.media ?? [] }]
    .sort((a, b) => a.edition.year - b.edition.year);
}

let draft = null; // the administrator's unsaved copy of the edition
let log = null;
let dirty = false; // someone is part-way through a form: do not redraw under them
let toast = '';

const path = () => (location.hash.startsWith('#/') ? location.hash.slice(1) : '/');
const route = () => path().split('/').filter(Boolean);

function render() {
  if (!store.state) {
    shown = null;
    $('#tabs').innerHTML = '';
    $('#view').innerHTML = store.locked ? html`<div class="wrap page"><h1>“She Gone” Cup</h1><p>This tournament is private.</p><button class="btn" data-act="signin">Sign in</button></div>`
      : store.online ? $('#view').innerHTML : html`<p class="wrap loading">No connection. Open the site once with signal and it will work offline after that.</p>`;
    return;
  }
  const [page = '', ...rest] = route();
  const model = { ...store.state, ...live(), ledger: store.ledger };
  model.arcs = archives(model);
  model.now = model.arcs.find((a) => a.edition === model.edition);
  const waiting = Object.keys(outbox()).length;
  const lost = refused();
  const { me } = store.state;

  const status = !connected ? '' : !store.online ? (waiting ? `Offline, ${waiting} saved` : 'Offline') : waiting ? `Sending ${waiting}` : 'Live';
  $('#top').innerHTML = html`<div class="wrap"><a class="mark" href="#/"><img src="${model.edition.logo ? mediaUrl(model.edition.logo) : 'assets/brand/06_wordmark_cream_on_green.svg'}" alt="${model.edition.club}"></a>
    ${status ? html`<span class="sync ${store.online && !waiting ? 'ok' : 'wait'}">${status}</span>` : ''}
    <a class="phone" href="#/rules" ${page === 'rules' ? html`aria-current="page"` : ''}>Rules</a>
    ${me ? html`${me.role === 'admin' ? html`<a class="wide" href="#/admin">Admin</a>` : ''}<button class="link" data-act="signout">Sign out</button>` : connected ? html`<button class="link" data-act="signin">Sign in</button>` : ''}</div>`;
  $('#tabs').innerHTML = html`${TABS.map(([id, label, cls]) => html`<a href="#/${id}" class="${cls ?? ''}" ${id === page || (id === 'more' && !TABS.some(([t]) => t === page)) ? html`aria-current="page"` : ''}>${label}</a>`)}`;
  $('#notices').innerHTML = html`
    ${connected ? '' : html`<p>Live scoring is not connected yet.</p>`}
    ${waiting && store.needsSignIn ? html`<p>Sign in again to send ${waiting} saved ${waiting === 1 ? 'score' : 'scores'}. <button class="link" data-act="signin">Sign in</button></p>` : ''}
    ${lost.length ? html`<p>${lost.length} ${lost.length === 1 ? 'entry was' : 'entries were'} not used. ${lost.slice(0, 4).map((o) => html`${model.edition.players.find((p) => p.id === o.playerId)?.short ?? ''}, ${model.edition.rounds.find((x) => x.id === o.roundId)?.course.short ?? ''} hole ${o.hole} ${{ gross: '', putts: 'putts ', last: 'last to finish ', bunker: 'bunker ', dist: 'tee shot ' }[o.kind]}(${o.value == null ? 'cleared' : o.kind === 'dist' ? feet(o.value) : o.value}): ${o.reason} `)}<button class="link" data-act="clear-refused">Dismiss</button></p>` : ''}
    ${toast ? html`<p>${toast}</p>` : ''}`;
  document.title = TITLES[page] ? `${TITLES[page]} | ${model.edition.name}` : model.edition.name;

  if (dirty) return;
  const out = String(page === 'admin' ? views.admin(model, draft, log)
    : VIEWS[page] ? VIEWS[page](model, rest)
    : html`<div class="wrap page"><h1>Page not found</h1><a class="btn" href="#/">Go home</a></div>`);
  if (out === shown) return; // leaves a playing video, an open menu or a scrolled table alone
  const key = document.activeElement?.dataset?.k;
  const open = [...document.querySelectorAll('#view details')].map((d) => d.open);
  $('#view').innerHTML = shown = out;
  if (lastPath === path()) document.querySelectorAll('#view details').forEach((d, i) => { if (i in open) d.open = open[i]; });
  lastPath = path();
  if (key) document.querySelector(`[data-k="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}
let shown = null; // what is in #view, or null once someone has typed into it
let lastPath = '';

function say(msg, stay) { toast = msg; render(); clearTimeout(say.t); if (!stay) say.t = setTimeout(() => { toast = ''; render(); }, 5000); }

async function enter() {
  const [page] = route();
  wantExtras(EXTRAS.includes(page));
  if (page === 'ledger' && route()[1] === 'add') $('#ledger-form')?.scrollIntoView();
  if (page === 'admin' && store.state?.me?.role === 'admin') {
    try { log = (await api('log', { edition_id: store.state.edition.id })).log; render(); } catch { /* offline: the log is optional */ }
  }
}
let at = path();
addEventListener('hashchange', () => {
  if (path() === at) return;
  if (dirty && !confirm('Leave without saving your changes?')) { history.replaceState(null, '', `#${at}`); return; }
  dirty = false; draft = null; shown = null;
  const sameSection = at.startsWith('/score') && path().startsWith('/score');
  at = path();
  render();
  if (!sameSection) { scrollTo(0, 0); $('#view').focus({ preventScroll: true }); }
  enter();
});
addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

// ── Sign in ─────────────────────────────────────────────────────────────────
function openSignIn() {
  const d = $('#signin');
  d.innerHTML = html`<form data-form="signin"><h2>Sign in</h2><label>Who are you?${store.state ? html`<select name="who" required><option value="">Choose your name</option>${store.state.edition.players.map((p) => html`<option>${p.short}</option>`)}</select>` : html`<input name="who" maxlength="40" required>`}</label>
    <label>Passcode<input name="code" type="password" autocomplete="current-password" required></label><p class="err" role="alert"></p>
    <button class="btn">Sign in</button><button type="button" class="link" data-act="close">Cancel</button></form>`;
  d.showModal();
}

// ── Administrator form ──────────────────────────────────────────────────────
function readForm() {
  const form = $('[data-form="edition"]');
  const edition = structuredClone(draft?.edition ?? store.state.edition);
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    const path = el.name.split('.');
    let at = edition;
    for (const k of path.slice(0, -1)) at = at[k];
    at[path.at(-1)] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? null : Number(el.value)) : el.value;
  }
  edition.rounds.forEach((r, i) => {
    r.games = Object.keys(GAMES).filter((id) => form.querySelector(`[data-game="${i}.${id}"]`).checked).map((id) => {
      const hole = form.querySelector(`[data-game-hole="${i}.${id}"]`)?.value;
      const stake = form.querySelector(`[data-game-stake="${i}.${id}"]`)?.value.replace(/[$,\s]/g, '');
      return { id, hole: hole ? Number(hole) : null, stake: stake ? Math.round(Number(stake) * 100) : null, prize: form.querySelector(`[data-game-prize="${i}.${id}"]`).value.trim() };
    });
  });
  edition.championId ||= null;
  edition.tiebreakers = edition.tiebreakers.filter(Boolean);
  edition.puttingOrder = edition.puttingOrder.filter(Boolean);
  return edition;
}
/** Keep typed values, apply a change, and redraw the form from the draft. */
const strokesFor = (e, r) => matchStrokes(e.players.filter((p) => r.teams.flat().includes(p.id)), r.course, e.allowance, e.strokeMethod);
/** Match strokes follow the handicaps: refill them as soon as anything they depend on is edited. */
function followHandicaps(name) {
  const one = name.match(/^rounds\.(\d+)\.(teams\.|course\.(rating|slope|par)$)/);
  if (!one && !/^(players\.\d+\.index|allowance|strokeMethod)$/.test(name)) return;
  const e = readForm();
  e.rounds.forEach((r, i) => {
    if (r.final || (one && Number(one[1]) !== i)) return;
    const strokes = strokesFor(e, r);
    if (!Object.values(strokes).every(Number.isFinite)) return; // half-typed
    for (const p of e.players) {
      const box = document.querySelector(`[name="rounds.${i}.strokes.${p.id}"]`);
      if (box) box.value = strokes[p.id] ?? 0;
    }
  });
}
function editDraft(change) {
  shown = null;
  const { scores, version } = draft ?? { scores: live().scores, version: dirty ? editVersion : store.state.version };
  const edition = readForm();
  change(edition);
  draft = { edition, scores, version };
  dirty = false; render(); dirty = true;
}
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  if (scale === 1 && file.size < 1e6 && ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return file;
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * scale), height: Math.round(bmp.height * scale) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((ok) => file.type === 'image/png' ? c.toBlob(ok, 'image/png') : c.toBlob(ok, 'image/jpeg', 0.82));
}
const setPath = (obj, path, v) => { const k = path.split('.'); const last = k.pop(); k.reduce((o, x) => o[x], obj)[last] = v; };

// ── Events ──────────────────────────────────────────────────────────────────
const actions = {
  signin: openSignIn,
  close: () => $('#signin').close(),
  signout: async () => {
    if (Object.keys(outbox()).length && !confirm('Some scores have not been sent yet. They stay on this phone until you sign in again. Sign out?')) return;
    await signOut();
  },
  'clear-refused': clearRefused,
  score: (el) => { const d = el.dataset; dirty = false; setEntry(d.round, d.player, Number(d.hole), 'gross', Number(d.value)); navigator.vibrate?.(8); },
  entry: (el) => { const d = el.dataset; dirty = false; setEntry(d.round, d.player, Number(d.hole), d.kind, d.value === '' ? null : Number(d.value)); },
  last: ({ dataset: d }) => {
    const round = store.state.edition.rounds.find((r) => r.id === d.round), was = live().side[d.round]?.last ?? {};
    dirty = false;
    for (const id of round.teams.flat()) if (id === d.player || was[id]?.[d.hole]) setEntry(d.round, id, Number(d.hole), 'last', id === d.player ? 1 : null);
  },
  finalize: async (el) => {
    const { edition } = store.state, round = edition.rounds.find((r) => r.id === el.dataset.round);
    if (!confirm(`Finalize ${round.name}? It goes on the leaderboard, and reopening it is done on the Administrator page.`)) return;
    await sync(); // anything still on this phone goes first
    if (Object.keys(outbox()).length) throw new Error('Some scores are still waiting to be sent. Try again when you have signal.');
    await api('finalize', { edition_id: edition.id, round_id: round.id, final: true });
    dirty = false; await sync(); say(`${round.name} is final.`);
  },
  reopen: async (el) => {
    if (!confirm('Reopen this round? It comes off the leaderboard until it is finalized again.')) return;
    await api('finalize', { edition_id: store.state.edition.id, round_id: el.dataset.round, final: false });
    await sync(); enter(); say('Round reopened.');
  },
  privacy: async () => { await api('site', { private: !store.state.private }); await sync(); },
  backup: async () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(await api('export', {}, 60e3), null, 1)], { type: 'application/json' }));
    a.download = 'she-gone-cup-backup.json'; a.click();
  },
  'clear-hole': (el) => {
    const round = store.state.edition.rounds.find((r) => r.id === el.dataset.round), hole = Number(el.dataset.hole);
    if (!confirm(`Clear every score and side-game entry on hole ${hole}?`)) return;
    const scores = live().scores[round.id] ?? {};
    const side = live().side[round.id] ?? {};
    dirty = false;
    for (const id of round.teams.flat()) {
      if (scores[id]?.[hole] != null) setEntry(round.id, id, hole, 'gross', null);
      for (const kind of Object.keys(side)) if (side[kind][id]?.[hole] != null) setEntry(round.id, id, hole, kind, null);
    }
  },
  recalc: () => editDraft((e) => {
    for (const r of e.rounds) if (!r.final) r.strokes = strokesFor(e, r);
  }),
  'add-player': () => editDraft((e) => {
    const id = $('#add-player').value;
    const known = archives({ ...store.state, ...live() }).flatMap((a) => a.edition.players).findLast((p) => p.id === id);
    const fresh = known ? { ...known } : { id: `p-${Math.random().toString(36).slice(2, 10)}`, name: '', short: '', index: 0 };
    e.players.push(fresh);
    for (const r of e.rounds) r.strokes[fresh.id] ??= 0;
  }),
  'remove-player': (el) => {
    const { id, short } = readForm().players[Number(el.dataset.i)], round = readForm().rounds.find((r) => r.teams.flat().includes(id));
    if (round) throw new Error(`${short} is in the ${round.name} pairings. Choose someone else there first.`);
    editDraft((e) => { e.players = e.players.filter((p) => p.id !== id); e.puttingOrder = e.puttingOrder.filter((x) => x !== id); for (const r of e.rounds) delete r.strokes[id]; });
  },
  'add-round': () => editDraft((e) => {
    const n = 1 + Math.max(...e.rounds.map((r) => Number(r.id.match(/\d+$/)?.[0] ?? 0)));
    e.rounds.push({ ...structuredClone(e.rounds.at(-1)), id: `r${n}`, name: `Round ${e.rounds.length + 1}`, date: '', time: '', final: false, puttingWinner: null, photo: null, dinner: { venue: '', paid: false, drinks: false } });
  }),
  'remove-round': (el) => {
    const r = readForm().rounds[Number(el.dataset.i)];
    if (Object.keys(live().scores[r.id] ?? {}).length) throw new Error(`${r.name} has scores, so it cannot be removed.`);
    editDraft((e) => { e.rounds = e.rounds.filter((x) => x.id !== r.id); });
  },
  'remove-media': async (el) => { if (confirm('Remove this for everyone?')) { await removeMedia(el.dataset.name); await sync(); } },
  settle: async (el) => {
    const d = el.dataset, { edition } = store.state, name = (id) => edition.players.find((p) => p.id === id).short;
    if (!confirm(`Record that ${name(d.from)} has paid ${name(d.to)} ${money(Number(d.cents))}?`)) return;
    await api('ledger_add', { edition_id: edition.id, round_id: null, category: 'payment', note: '', cents: Number(d.cents), payer: d.from, shares: [d.to] });
    await sync(); say('Marked as paid.');
  },
  'remove-ledger': async (el) => { if (confirm('Remove this entry? The removal is kept in the change log.')) { await api('ledger_remove', { id: Number(el.dataset.id) }); await sync(); } },
  'add-note': () => editDraft((e) => e.notes.push({ date: e.startDate, title: '', detail: '' })),
  'remove-note': (el) => editDraft((e) => e.notes.splice(Number(el.dataset.i), 1)),
  'remove-file': (el) => editDraft((e) => setPath(e, el.dataset.path, null)),
  discard: () => { dirty = false; draft = null; shown = null; render(); },
};
const forms = {
  signin: async (form, data) => {
    try {
      await signIn(data.get('who'), data.get('code'));
      $('#signin').close(); enter();
    } catch (err) { form.querySelector('.err').textContent = err.message; }
  },
  distance: async (form, data) => {
    const round = store.state.edition.rounds.find((r) => r.id === form.dataset.round), hole = Number(form.dataset.hole);
    const was = live().side[round.id]?.dist ?? {};
    dirty = false;
    for (const id of round.teams.flat()) {
      const ft = data.get(`${id}.ft`), inch = data.get(`${id}.in`);
      const v = ft === '' && inch === '' ? null : Number(ft) * 12 + Number(inch);
      if (v !== (was[id]?.[hole] ?? null)) setEntry(round.id, id, hole, 'dist', v);
    }
    say('Distances saved.');
  },
  media: async (form, data) => {
    const files = data.getAll('files').filter((f) => f.size), failed = [];
    const big = files.find((f) => f.type.startsWith('video/') && f.size > 50 * 1024 * 1024);
    if (big) throw new Error(`${big.name} is over 50 MB. Trim it first, then add it again.`);
    form.querySelector('.btn').disabled = true;
    for (const [i, file] of files.entries()) {
      say(`Uploading ${i + 1} of ${files.length}…`, true);
      try { await uploadMedia(file.type.startsWith('video/') ? file : await shrink(file), { roundId: data.get('round') || null, caption: data.get('caption') }); }
      catch (err) { failed.push(`${file.name}: ${err.message ?? 'could not be read.'}`); }
    }
    dirty = false; shown = null; await sync();
    say(failed.length ? `${files.length - failed.length} of ${files.length} added. ${failed.join(' ')}` : `${files.length === 1 ? 'Added' : `All ${files.length} added`}.`);
  },
  ledger: async (_f, data) => {
    const amount = String(data.get('amount')).replace(/[$,\s]/g, '');
    if (!/^\d+(\.\d{1,2})?$/.test(amount)) throw new Error('Enter the amount as dollars, such as 120 or 84.50.');
    await api('ledger_add', { edition_id: store.state.edition.id, round_id: data.get('round') || null, category: data.get('category'), note: data.get('note').trim(), cents: Math.round(Number(amount) * 100), payer: data.get('payer'), shares: data.getAll('shares') });
    dirty = false; shown = null; location.hash = '#/ledger'; await sync(); render(); say('Added to the ledger.');
  },
  extras: async (form, data) => {
    const round = store.state.edition.rounds.find((r) => r.id === form.dataset.round);
    const pw = data.get('puttingWinner');
    await api('extras', { edition_id: store.state.edition.id, round_id: round.id,
      putting_winner: pw === null ? round.puttingWinner : pw === '' ? null : Number(pw),
      dinner: { venue: data.get('venue'), paid: data.has('paid'), drinks: data.has('drinks') } });
    dirty = false; await sync(); say('Dinner saved.');
  },
  edition: async () => {
    const edition = readForm();
    const version = draft?.version ?? editVersion;
    const [problem] = validateEdition(edition);
    if (problem) { $('#save-msg').textContent = problem; return; }
    const { scores } = live();
    const facts = (r) => JSON.stringify([r.strokes, r.course.si, r.course.pars, r.teams]);
    const moved = edition.rounds.filter((r) => scores[r.id] && facts(r) !== facts(store.state.edition.rounds.find((o) => o.id === r.id) ?? r));
    if (moved.length && !confirm(`${moved.map((r) => r.name).join(' and ')} already has scores. Saving recalculates its results with the new strokes, pars or pairings. Continue?`)) return;
    const caps = (x) => JSON.stringify([x.players.map((p) => p.index), x.rounds.map((r) => r.strokes)]);
    if (Object.keys(scores).length && caps(edition) !== caps(store.state.edition) && !confirm('House rules lock handicaps before the first round, and play has started. Change them anyway? It will be recorded in the change log.')) return;
    try {
      await api('save_edition', { edition, version });
      dirty = false; draft = null; await sync(); say('Tournament saved.');
    } catch (err) { $('#save-msg').textContent = err.message; }
  },
  'new-edition': async (_f, data) => {
    const { id } = await api('new_edition', { copy_from: store.state.edition.id, year: Number(data.get('year')) });
    dirty = false; await sync(); say(`${id} created. Switch to it below when you are ready to set it up.`);
  },
  'switch-edition': async (_f, data) => {
    await api('site', { edition_id: data.get('id') });
    dirty = false; draft = null; await sync(); say('The website now shows that edition.');
  },
};
let editVersion = null; // the version on screen when the administrator began typing

const guard = (fn) => Promise.resolve().then(fn).catch((err) => { if (!('status' in err)) console.error(err); say(err.message); });

document.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]');
  if (act) guard(() => actions[act.dataset.act](act));
});
document.addEventListener('input', (e) => {
  if (e.target.type !== 'file' && e.target.closest('#view form')) {
    if (!dirty) editVersion = store.state.version;
    dirty = true; shown = null;
  }
});
document.addEventListener('submit', (e) => {
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  guard(() => { if (!dirty) editVersion = store.state.version; return forms[form.dataset.form](form, new FormData(form)); });
});
document.addEventListener('change', (e) => {
  if (e.target.closest('[data-form=edition]')) followHandicaps(e.target.name);
  const target = e.target.dataset.upload;
  const file = e.target.files?.[0];
  if (!target || !file) return;
  guard(async () => {
    say('Uploading…');
    const blob = await shrink(file);
    const name = await uploadMedia(blob, { gallery: false });
    editDraft((ed) => setPath(ed, target, name)); say('Uploaded. Save changes to publish it.');
  });
});

subscribe(render);
render();
start();
enter();
if ('serviceWorker' in navigator) {
  // A new version has arrived: show it straight away, unless someone is part way through typing.
  const updating = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating && !dirty && !draft && !document.querySelector('dialog[open]')) location.reload(); });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => { /* no signal */ }); });
  }).catch(() => { /* needs https */ });
}
