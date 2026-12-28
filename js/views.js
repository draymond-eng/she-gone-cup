import { html } from './html.js';
import { activeRound, computeRound, computeStandings, HOLES, teamName } from './scoring.js';
import { birdies, closest, feet, GAMES, sandies, skins, snake } from './sidegames.js';
import { latest, subnav } from './pages.js';
import { money, scenarios, stakeText } from './stats.js';
import { mediaUrl } from './store.js';

// ── Formatting ──────────────────────────────────────────────────────────────
const dateFmt = (iso, opts) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts }) : '');
export const longDate = (iso) => dateFmt(iso, { weekday: 'long', month: 'long', day: 'numeric' }) || 'Date to be set';
export const shortDate = (iso) => dateFmt(iso, { weekday: 'short', month: 'short', day: 'numeric' }) || 'Date to be set';
export const clock = (t) => {
  if (!t) return 'Time to be set';
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
export const dateRange = (e) => {
  if (!e.startDate) return String(e.year);
  const month = (d) => dateFmt(d, { month: 'long' }), day = (d) => Number(d.slice(8));
  const end = month(e.startDate) === month(e.endDate) ? day(e.endDate) : `${month(e.endDate)} ${day(e.endDate)}`;
  return `${month(e.startDate)} ${day(e.startDate)}–${end}, ${e.startDate.slice(0, 4)}`;
};
export const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
export const pts = (n) => (n == null ? '—' : n === 0.5 ? '½' : Number.isInteger(n) ? n : n % 1 === 0.5 ? `${Math.floor(n)}½` : n);
const dots = (n) => (n ? html`<span class="dots" role="img" aria-label="${n} ${n === 1 ? 'stroke' : 'strokes'}">${'•'.repeat(n)}</span>` : '');
export const player = (e, id) => e.players.find((p) => p.id === id);
// Calendar days until a round, judged by today's date where the course is.
const daysUntil = (e, r) => (Date.parse(r.date) - Date.parse(new Date().toLocaleDateString('en-CA', { timeZone: e.timeZone }))) / 864e5;
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ── Shared pieces ───────────────────────────────────────────────────────────
export function matchStatus(e, round, res) {
  if (res.official) {
    const w = res.official.winner;
    return {
      head: res.official.text,
      sub: w === 'half' ? 'Match halved' : `${teamName(e, round, w)} win`,
      side: w === 'half' ? null : w,
    };
  }
  if (!res.started) return { head: 'Not started', sub: `${longDate(round.date)}, ${clock(round.time)}`, side: null };
  const left = `${plural(res.remaining, 'hole')} left`;
  if (res.leader == null) return { head: 'AS', sub: `All square, ${left}`, side: null };
  return { head: `${Math.abs(res.lead)} UP`, sub: `${teamName(e, round, res.leader)} lead, ${left}`, side: res.leader };
}

function drinksLine(e, round, side) {
  const { holder, unclear } = snake(round, side);
  const who = holder && player(e, holder).short;
  if (round.dinner.drinks && who) return `${who} bought the first round`;
  if (!round.final) return who ? `${who} has the snake` : 'Snake holder buys first drinks';
  return who ? `${who} owes the first round of drinks` : unclear ? 'Snake holder not settled' : 'No drinks owed';
}
function dinnerLine(e, round, res) {
  const { state, team } = res.dinner;
  if (state === 'putting') return 'Match halved. A team putting contest decides who pays for dinner.';
  if (state === 'owed') return round.dinner.paid ? `${teamName(e, round, team)} paid for dinner` : `${teamName(e, round, team)} owe dinner`;
  return 'Losing team pays for dinner';
}

const versus = (e, round, res) => html`
  <div class="versus">
    ${[0, 1].map((side) => html`
      ${side ? html`<span class="vs">vs</span>` : ''}
      <div class="side ${res?.official?.winner === side ? 'won' : ''}">
        <strong>${teamName(e, round, side)}</strong>
        <span>${round.teams[side].map((id) => round.strokes[id]).join(' and ')} strokes</span>
      </div>`)}
  </div>`;

function leaderTable(e, st, { full = false, holder = null } = {}) {
  return html`<div class="scroll"><table class="board ${full ? 'full' : ''}">
    <caption class="sr">Championship leaderboard</caption>
    <thead><tr><th scope="col" class="l">Player</th>
      ${full ? e.rounds.map((r) => html`<th scope="col">${r.course.short}</th>`) : ''}
      <th scope="col">Pts</th><th scope="col">Diff</th>${full ? html`<th scope="col">Net</th>` : ''}</tr></thead>
    <tbody>${st.rows.map((r) => html`<tr class="${r.player.id === e.championId ? 'champ' : ''}">
      <th scope="row" class="l"><span class="rank">${st.counted ? `${r.tiedRank ? 'T' : ''}${r.rank}` : ''}</span>${r.player.short}${r.player.id === holder ? SNAKE : ''}</th>
      ${full ? e.rounds.map((round) => html`<td>${pts(r.rounds[round.id]?.points)}</td>`) : ''}
      <td class="pts">${r.points === 0 ? 0 : pts(r.points)}</td><td>${signed(r.differential)}</td>${full ? html`<td>${r.holesPlayed ? r.net : '—'}</td>` : ''}</tr>`)}
    </tbody></table></div>`;
}

export const photo = (name, alt, cls = '') => (name ? html`<img class="photo ${cls}" src="${mediaUrl(name)}" alt="${alt}">` : '');

// The club's pointing golfer (assets/brand/01), in cream for the green background.
const golfer = html`<g fill="none" stroke="#F5F0E6" stroke-linecap="round" stroke-linejoin="round">
  <path stroke-width="8" d="M104 65Q113 48 131 54Q146 59 147 75L132 79Q118 74 107 81Z" fill="#F5F0E6"/><path stroke-width="6" d="M137 72L160 75M119 78Q112 91 120 104Q130 113 143 104L150 91"/><path stroke-width="4" d="M146 95L170 94M166 90L166 99"/>
  <path stroke-width="8" d="M117 111Q103 113 91 129L86 180Q111 197 153 185L151 131Q143 117 132 112" fill="#102E25"/><path stroke-width="10" d="M147 128L175 112L223 62L255 37"/><path stroke-width="7" d="M152 143L184 126L230 74"/><path stroke-width="6" d="M254 37L274 28M253 37L266 40"/>
  <path stroke-width="9" d="M96 133L79 163L82 197"/><path stroke-width="5" d="M82 193L72 296M70 296Q75 303 88 299"/><path stroke-width="8" d="M89 185L154 189L151 248L140 305L117 305L116 237L109 242L104 305L80 306L79 239Z" fill="#F5F0E6"/><path stroke-width="4" stroke="#102E25" d="M116 205L115 237M140 203L140 231"/>
  <path stroke-width="7" d="M79 305Q67 309 62 320Q77 328 106 322L105 306M119 305Q124 315 118 322Q138 328 162 321Q155 309 141 304" fill="#F5F0E6"/><path stroke-width="5" d="M47 327Q112 333 181 327M73 325L62 313M87 327L88 315M162 327L174 317"/></g>`;
const dropSign = html`<g transform="rotate(-4 255 270)"><path d="M249 270h12v52l-6 7-6-7z" fill="#F5F0E6"/><rect x="190" y="214" width="130" height="60" rx="5" fill="#F5F0E6"/><rect x="195.500" y="219.500" width="119" height="49" rx="3" fill="none" stroke="#102E25" stroke-width="2.500"/>
  <text x="256.500" y="257" text-anchor="middle" font-size="36" font-weight="700" letter-spacing="2" fill="#102E25">DROP</text></g><path d="M232 326q24 -4 50 1" fill="none" stroke="#F5F0E6" stroke-width="5" stroke-linecap="round"/>`;
const dunes = html`<svg class="dunes" viewBox="0 0 1200 420" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
  <path d="M0 250C180 190 330 160 520 215S880 300 1200 190V420H0Z" fill="#173d31"/><path d="M0 345C240 270 450 330 660 318S1010 235 1200 290V420H0Z" fill="#1f4c3d"/>
  <g transform="translate(965 58) scale(.66)">${golfer}${dropSign}</g></svg>`;

const SNAKE = html`<svg class="snake" viewBox="0 0 24 24" role="img" aria-label="has the snake"><title>Has the snake</title><path d="M3 18c3 3 6 1 6-2s3-5 6-3 6 0 5-4-5-5-7-2" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M13 7l-3-2m3 2l-3 1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`;
/** Who holds the snake in the round being played, if anyone. */
export const snakeNow = (e, side) => {
  const round = activeRound(e);
  return round.final || !round.games.some((g) => g.id === 'snake') ? null : snake(round, side[round.id]).holder;
};

// ── Home ────────────────────────────────────────────────────────────────────
export function home({ edition: e, scores, side, now }) {
  const st = computeStandings(e, scores);
  const round = activeRound(e);
  const res = st.results[e.rounds.indexOf(round)];
  const champ = player(e, e.championId);
  const lead = st.rows.filter((r) => r.rank === 1);
  const days = daysUntil(e, round);

  let feature;
  if (champ) {
    feature = html`<p class="kicker">${e.year} Champion</p><h2>${champ.name}</h2><p>${pts(st.rows.find((r) => r.player === champ).points)} ${st.rows.find((r) => r.player === champ).points === 1 ? 'point' : 'points'}, ${signed(st.rows.find((r) => r.player === champ).differential)} differential</p>
      <a class="btn" href="#/leaderboard">Final leaderboard</a>`;
  } else if (st.complete) {
    feature = html`<p class="kicker">Every round is final</p><h2>Awaiting confirmation</h2><p>The champion is named once the results are confirmed.</p><a class="btn" href="#/leaderboard">See the leaderboard</a>`;
  } else {
    const s = matchStatus(e, round, res);
    feature = html`<p class="kicker">${res.complete ? `Waiting to be finalized: ${round.name}` : res.started ? `Live now: ${round.name}` : `Next tee time: ${round.name}`}</p>
      <h2>${res.started ? s.head : clock(round.time)}</h2>
      <p>${res.started ? s.sub : `${longDate(round.date)}${days > 1 ? `, in ${days} days` : days === 1 ? ', tomorrow' : days === 0 ? ', today' : ''}`}</p>
      ${versus(e, round, res)}
      <p>${round.course.name}</p>
      <a class="btn" href="#/score/${round.id}">${res.started ? 'Open live scoring' : 'Open the scorecard'}</a>`;
  }
  return html`
    <section class="hero ${e.heroPhoto ? 'has-photo' : ''}">
      ${e.heroPhoto ? photo(e.heroPhoto, '') : dunes}
      <div class="wrap">
        <p class="kicker">${e.ordinal}</p><h1>${e.name.replace(/“She Gone”/, "“She\u00a0Gone”")}</h1>
        <p class="when">${dateRange(e)}<br>${e.location}</p><p class="tagline">${e.tagline}</p>
      </div>
    </section>
    <div class="wrap two">
      <section class="feature">${feature}</section>
      <section><h2>Leaderboard</h2>
        <p class="muted">${!st.counted ? 'No points yet. They are awarded when a round is finalized.' : lead.length > 1 ? `${lead.map((r) => r.player.short).join(', ')} share the lead.` : `${lead[0].player.short} leads.`}</p>
        ${leaderTable(e, st, { holder: snakeNow(e, side) })}<a class="more" href="#/leaderboard">Full leaderboard</a>${scenarios(now).stage === 'final' ? html` <a class="more" href="#/scenarios">What each golfer needs</a>` : ''}</section>
    </div>
    ${latest(now, 5)}
    <section class="wrap"><h2>${e.rounds.length === 3 ? 'The three rounds' : 'The rounds'}</h2><ol class="program">
      ${e.rounds.map((r, n) => {
        const s = matchStatus(e, r, st.results[n]);
        return html`<li><a href="#/score/${r.id}"><span class="p-when">${shortDate(r.date)}<br>${clock(r.time)}</span>
          <span class="p-what"><strong>${r.course.name}</strong>${teamName(e, r, 0)} vs ${teamName(e, r, 1)}</span>
          <span class="p-res">${r.final || st.results[n].started ? s.head : r.name}</span></a></li>`;
      })}</ol></section>
    <section class="wrap"><h2>The field</h2><ul class="field">
      ${e.players.map((p) => html`<li><strong><a href="#/players/${p.id}">${p.name}</a></strong><span>${p.index.toFixed(1)} index</span></li>`)}</ul><a class="more" href="#/players">Players and match strokes</a></section>`;
}

// ── Itinerary ───────────────────────────────────────────────────────────────
export function itinerary({ edition: e, scores, me }) {
  const dates = [...new Set([...e.rounds.map((r) => r.date), ...e.notes.map((n) => n.date)])].sort((a, b) => (a || '9').localeCompare(b || '9'));
  return html`<div class="wrap page"><h1>Itinerary</h1><p class="muted">${dateRange(e)}. All times are local to the course.<br>${e.address || e.location}</p>
    ${e.guide ? html`<p><a class="btn" href="${e.guide}" target="_blank" rel="noopener">Download the trip guide (PDF)</a></p><p class="muted small">If the guide and this site differ, the handicaps, strokes and rules here are the current ones.</p>` : ''}
    ${dates.map((d) => html`<section class="day"><h2>${longDate(d)}</h2>
      ${e.notes.filter((n) => n.date === d).map((n) => html`<div class="note"><h3>${n.title}</h3><p class="pre">${n.detail}</p></div>`)}
      ${e.rounds.filter((r) => r.date === d).map((r) => {
        const res = computeRound(r, scores[r.id]);
        return html`<article class="round">${photo(r.photo, r.course.name, 'wide')}
          <div class="round-head"><div><p class="kicker">${r.name}</p><h3>${r.course.name}</h3></div><p class="tee">${clock(r.time)}</p></div>
          ${versus(e, r, res)}
          <p class="muted">Par ${r.course.par}, rating ${r.course.rating.toFixed(1)}, slope ${r.course.slope}. ${e.tees} tees. Designed by ${r.course.designer}.</p>${r.course.note ? html`<p>${r.course.note}</p>` : ''}
          <p class="dinner"><strong>Dinner</strong> ${r.dinner.venue ? `${r.dinner.venue}. ` : ''}${dinnerLine(e, r, res)}.</p>
          <a class="more" href="#/score/${r.id}/card">Scorecard</a> ${r.games.length ? html`<a class="more" href="#/games">Side games</a>` : ''}</article>`;
      })}</section>`)}
    ${me?.role === 'admin' ? html`<p><a class="more" href="#/admin">Edit the itinerary</a></p>` : ''}</div>`;
}

// ── Live scoring ────────────────────────────────────────────────────────────
export function score({ edition: e, scores, side, me }, [rid, part]) {
  const all = e.rounds.map((r) => computeRound(r, scores[r.id]));
  const round = e.rounds.find((r) => r.id === rid) ?? activeRound(e);
  const res = all[e.rounds.indexOf(round)];
  const canScore = Boolean(me) && !round.final;
  const firstOpen = res.holes.find((h) => !h.complete)?.hole ?? 1;
  const hole = Math.min(HOLES, Math.max(1, Number(part) || firstOpen));
  const s = matchStatus(e, round, res);
  const card = part === 'card';
  return html`<div class="scoring">
    <nav class="rounds" aria-label="Rounds">${e.rounds.map((r) => html`<a href="#/score/${r.id}" ${r === round ? html`aria-current="page"` : ''}>${r.course.short}</a>`)}</nav>
    <div class="status ${s.side === 0 ? 's0' : s.side === 1 ? 's1' : ''}" aria-live="polite"><strong>${s.head}</strong><span>${s.sub}</span></div>
    <div class="wrap narrow">
      ${card ? html`<a class="btn ghost back" href="#/score/${round.id}/${firstOpen}">Hole by hole</a>` : ''}
      ${card ? fullCard(e, round, res) : holeEntry(e, round, res, hole, canScore, side[round.id])}
      ${!me ? html`<p class="center"><button class="btn" data-act="signin">Sign in to keep score</button></p>` : ''}
      ${me && !canScore ? html`<p class="center muted">${`${round.name} is final. It can be reopened on the Administrator page to correct a score.`}</p>` : ''}
      ${res.official || res.complete ? resultPanel(e, round, res, me) : ''}
    </div></div>`;
}

function holeEntry(e, round, res, hole, canScore, side) {
  const holder = round.games.some((g) => g.id === 'snake') ? snake(round, side).holder : null;
  const h = res.holes[hole - 1];
  const verdict = !h.complete
    ? (Object.values(h.gross).some((g) => g != null) ? 'Waiting for all four scores' : canScore ? 'Tap a blank box for par, or use + and −' : 'No scores yet')
    : h.winner === 'half' ? 'Hole halved' : `${teamName(e, round, h.winner)} win the hole`;
  return html`
    <div class="hole-head">
      <h1><span>Hole</span> ${hole}</h1>
      <p><strong>Par ${h.par}</strong>Stroke index ${h.si}</p>
      <a class="btn ghost" href="#/score/${round.id}/card">Full card</a>
    </div>
    ${round.teams.map((team, side) => html`<section class="team t${side} ${h.winner === side ? 'won' : ''}" aria-label="${teamName(e, round, side)}">
      <header><span>${teamName(e, round, side)}</span><span class="best">Best net <b>${h.best[side] ?? '–'}</b></span></header>
      ${team.map((id) => {
        const p = player(e, id), g = h.gross[id];
        const d = (n) => html`data-round="${round.id}" data-player="${id}" data-hole="${hole}" data-value="${n}"`;
        return html`<div class="entry"><div class="who"><strong>${p.short} ${id === holder ? SNAKE : ''}${dots(h.strokes[id])}</strong><span>${g == null ? 'Net –' : `Net ${h.net[id]}`}</span></div>
          ${canScore ? html`<div class="stepper">
            <button data-act="score" data-k="${id}-" ${d(Math.max(1, (g ?? h.par) - 1))} aria-label="${p.short}: one fewer">−</button>
            <button class="num ${g == null ? 'empty' : ''}" data-act="score" data-k="${id}=" ${d(g ?? h.par)} aria-label="${p.short}: ${g == null ? `blank, tap to enter par ${h.par}` : `${g} strokes`}">${g ?? ''}</button>
            <button data-act="score" data-k="${id}+" ${d(Math.min(20, (g ?? h.par) + 1))} aria-label="${p.short}: one more">+</button></div>`
          : html`<span class="gross">${g ?? '–'}</span>`}</div>`;
      })}</section>`)}
    <p class="verdict" aria-live="polite">${verdict}</p>
    <div class="step-nav">
      ${hole > 1 ? html`<a class="btn ghost" href="#/score/${round.id}/${hole - 1}">Hole ${hole - 1}</a>` : html`<span></span>`}
      ${hole < HOLES ? html`<a class="btn" data-k="next" href="#/score/${round.id}/${hole + 1}">Hole ${hole + 1}</a>` : html`<a class="btn" href="#/score/${round.id}/card">Full card</a>`}
    </div>
    <nav class="strip" aria-label="Holes">${res.holes.map((x) => html`<a href="#/score/${round.id}/${x.hole}" class="${x.winner === 0 ? 'w0' : x.winner === 1 ? 'w1' : x.winner === 'half' ? 'half' : ''}" ${x.hole === hole ? html`aria-current="page"` : ''}>${x.hole}</a>`)}</nav>
    <p class="key"><span class="k0"></span>${teamName(e, round, 0)} <span class="k1"></span>${teamName(e, round, 1)} <span class="kh"></span>Halved</p>
    ${holeGames(e, round, hole, canScore, side)}
    ${res.missing.length ? html`<p class="warn">Still missing scores on ${res.missing.length === 1 ? 'hole' : 'holes'} ${res.missing.join(', ')}. ${res.through ? `The match is shown through hole ${res.through}.` : 'The match starts once hole 1 is in.'}</p>` : ''}
    ${canScore && Object.values(h.gross).some((g) => g != null) ? html`<p class="center"><button class="link" data-act="clear-hole" data-round="${round.id}" data-hole="${hole}">Clear hole ${hole}</button></p>` : ''}`;
}

export function fullCard(e, round, res) {
  const ids = round.teams.flat();
  const totals = (label, g, n, holes) => html`<tr class="total"><th scope="row">${label}</th><td>${holes.reduce((a, h) => a + h.par, 0)}</td><td></td>
    ${ids.map((id) => html`<td>${res.players[id][g] ?? '–'}<small>${res.players[id][n] ?? ''}</small></td>`)}<td></td></tr>`;
  const rowFor = (h) => html`<tr><th scope="row"><a href="#/score/${round.id}/${h.hole}">${h.hole}</a></th><td>${h.par}</td><td class="si">${h.si}</td>
    ${ids.map((id, i) => html`<td class="${h.winner === (i < 2 ? 0 : 1) && h.net[id] === h.best[i < 2 ? 0 : 1] ? 'ball' : ''}">${h.gross[id] ?? (h.strokes[id] ? '' : '–')}${h.gross[id] == null ? '' : html`<small>${h.net[id]}</small>`}${dots(h.strokes[id])}</td>`)}
    <td class="run ${h.lead > 0 ? 'r0' : h.lead < 0 ? 'r1' : ''}">${h.lead == null ? '' : h.lead === 0 ? 'AS' : `${Math.abs(h.lead)} UP`}</td></tr>`;
  return html`<div class="scroll"><table class="card"><caption>${round.course.name}. Gross score, with net beneath, worked out from each golfer's match strokes. The number under each name is strokes for the round; dots show where they fall.</caption>
    <thead><tr><th scope="col">Hole</th><th scope="col">Par</th><th scope="col">SI</th>${ids.map((id, i) => html`<th scope="col" class="${i < 2 ? 'h0' : 'h1'}">${player(e, id).short}<small aria-label="${plural(round.strokes[id], 'stroke')}">${round.strokes[id] ? `+${round.strokes[id]}` : '0'}</small></th>`)}<th scope="col">Match</th></tr></thead>
    <tbody>${res.holes.slice(0, 9).map(rowFor)}${totals('Front', 'out', 'netOut', res.holes.slice(0, 9))}
    ${res.holes.slice(9).map(rowFor)}${totals('Back', 'in', 'netIn', res.holes.slice(9))}${totals('Total', 'gross', 'net', res.holes)}</tbody></table></div>
    <p class="key"><span class="k0"></span>${teamName(e, round, 0)} <span class="k1"></span>${teamName(e, round, 1)}</p>`;
}

function resultPanel(e, round, res, me) {
  const w = res.official?.winner;
  return html`<section class="result"><h2>${res.official ? (w === 'half' ? 'Match halved' : `${teamName(e, round, w)} win ${res.official.text}`) : 'Round complete'}</h2>
    <dl><dt>Official result</dt><dd>${res.official?.text ?? '–'}</dd>
      <dt>18-hole differential</dt><dd>${res.differential === 0 ? 'Level' : `${teamName(e, round, res.leader)} ${signed(Math.abs(res.differential))}`}${res.complete ? '' : ' so far'}</dd></dl>
    ${!res.complete ? html`<p class="warn">Keep playing. All 18 holes count toward the championship tiebreaker.</p>` : ''}
    ${res.complete && !round.final ? html`<div class="finalize"><p><strong>All 72 scores are in.</strong> Check the full card, then finalize to put this round on the leaderboard.</p>${me ? html`<button class="btn" data-act="finalize" data-round="${round.id}">Finalize ${round.name}</button>` : ''}</div>` : ''}
    ${round.final ? html`<p><strong>Final.</strong> This round counts on the leaderboard.</p>` : ''}
    <p class="dinner">${dinnerLine(e, round, res)}</p>
    ${me ? html`<form data-form="extras" data-round="${round.id}">
      ${w === 'half' ? html`<label>Putting contest winner<select name="puttingWinner"><option value="">Not played yet</option>
        ${[0, 1].map((s) => html`<option value="${s}" ${round.puttingWinner === s ? html`selected` : ''}>${teamName(e, round, s)}</option>`)}</select></label>` : ''}
      <label>Where was dinner?<input name="venue" maxlength="120" value="${round.dinner.venue}"></label>
      <label class="check"><input type="checkbox" name="paid" ${round.dinner.paid ? html`checked` : ''}> Dinner has been paid</label>
      ${round.games.some((g) => g.id === 'snake') ? html`<label class="check"><input type="checkbox" name="drinks" ${round.dinner.drinks ? html`checked` : ''}> The snake holder has bought the first round</label>` : ''}
      <button class="btn">Save</button></form><p><a class="more" href="#/ledger">Put the bill in the ledger</a></p>` : ''}</section>`;
}

// ── Leaderboard ─────────────────────────────────────────────────────────────
const BREAK = { differential: 'highest hole differential', net: 'lowest total net score', putting: 'individual putting contest' };
export function leaderboard({ edition: e, scores, side, ledger }) {
  return html`<div class="wrap page"><h1>Leaderboard</h1>${subnav('leaderboard')}${boards(e, scores, side, ledger)}</div>`;
}
export function boards(e, scores, side, ledger = null) {
  const bill = (r) => (ledger?.entries ?? []).filter((x) => x.edition_id === e.id && x.round_id === r.id && x.category === 'dinner').reduce((a, x) => a + x.cents, 0);
  const st = computeStandings(e, scores);
  const now = computeStandings(e, scores, { provisional: true });
  const playing = e.rounds.filter((r, i) => !r.final && st.results[i].started);
  const done = e.rounds.filter((r) => r.final).length;
  const champ = player(e, e.championId);
  return html`
    <p class="muted">${champ ? `${champ.name} is the ${e.year} champion.` : st.complete ? 'Every round is final. The champion is awaiting confirmation.' : `${done} of ${e.rounds.length} rounds final. Points are added when a round is finalized.`}</p>
    ${leaderTable(e, st, { full: true, holder: snakeNow(e, side) })}
    <p class="muted small">Level on points? In order: ${e.tiebreakers.map((t) => BREAK[t]).join(', then ')}. Net is the total of each golfer's own net scores.</p>
    ${playing.length ? html`<h2>If play stopped now</h2><p class="muted">Provisional. Includes ${playing.map((r) => r.course.short).join(' and ')}, still in play.</p>${leaderTable(e, now, { holder: snakeNow(e, side) })}` : ''}
    <h2>Matches</h2><ul class="matches">${e.rounds.map((r, i) => {
      const s = matchStatus(e, r, st.results[i]);
      return html`<li><div><strong>${r.course.name}</strong><span>${teamName(e, r, 0)} vs ${teamName(e, r, 1)}</span></div><div class="right"><strong>${s.head}</strong><span>${s.sub}</span></div></li>`;
    })}</ul>
    <h2>Dinner and drinks</h2><ul class="matches">${e.rounds.map((r, i) => html`<li><div><strong>${shortDate(r.date)}</strong><span>${r.dinner.venue || r.course.short}</span></div>
      <div class="right"><strong>${dinnerLine(e, r, st.results[i])}</strong>${bill(r) ? html`<span>${money(bill(r))}</span>` : ''}${r.games.some((g) => g.id === 'snake') ? html`<strong>${drinksLine(e, r, side[r.id])}</strong>` : ''}</div></li>`)}</ul>`;
}

// ── Rules ───────────────────────────────────────────────────────────────────
export function rules({ edition: e }) {
  const p = e.points;
  return html`<div class="wrap page"><h1>Rules</h1><p class="muted">${e.rounds.length * 18}-hole, rotating-partner net best ball match play.</p>
    <h2>Competition</h2><ul class="plain"><li>Each player plays their own golf ball.</li><li>The lowest individual net score on each team counts for that hole.</li><li>The team with the lower net score wins the hole. Equal net scores halve it.</li><li>Everyone partners with everyone exactly once.</li><li>All 18 holes must be completed, even if a team clinches the match early.</li><li>The losing team pays for dinner after every round.</li></ul>
    <h2>Championship points</h2><dl class="points"><div><dt>Win</dt><dd>${pts(p.win)}</dd></div><div><dt>Tie</dt><dd>${pts(p.tie)}</dd></div><div><dt>Loss</dt><dd>${pts(p.loss)}</dd></div></dl>
    <p>Most points wins the Cup. If players finish level, these decide it in order:</p><ol class="plain">${e.tiebreakers.map((t) => html`<li>${{ differential: 'Highest cumulative match-play hole differential.', net: 'Lowest cumulative individual net score using assigned match strokes.', putting: 'Individual putting contest.' }[t]}</li>`)}</ol>
    <p>If a match ends all square, a team putting contest decides who pays for dinner. Both teams still receive ${pts(p.tie)} point.</p>
    <h2>Handicaps</h2><p>${e.allowance}% allowance, playing off the lowest course handicap, from the ${e.tees} tees. ${e.strokeMethod === 'whs' ? 'Each playing handicap is rounded, then the lowest is subtracted.' : 'The lowest unrounded course handicap is subtracted first, then the result is rounded once.'} (The USGA normally recommends 90% for four-ball match play; the Cup uses its own allowance.)</p>
    <p><a class="more" href="#/players">Match strokes for each golfer</a></p>
    <p class="muted small">Strokes fall on the lowest stroke-index holes first. A dot beside a name means one stroke on that hole, two dots mean two.</p>
    ${e.houseRules.trim() ? html`<h2>House rules</h2><dl class="how">${e.houseRules.split('\n').filter((l) => l.trim()).map((l) => {
      const i = l.indexOf(':');
      return html`<dt>${i < 0 ? '' : l.slice(0, i)}</dt><dd>${l.slice(i + 1).trim()}</dd>`;
    })}</dl><p class="muted small">These are custom “She Gone” Cup rules, rather than strictly USGA-compliant competition rules.</p>` : ''}
    <h2>Side games</h2><p>Snake runs every day, with other games by round. None of them affect the Cup or dinner.</p><a class="more" href="#/games">Side games and rules</a></div>`;
}

// ── Side games ──────────────────────────────────────────────────────────────
const names = (e, ids) => ids.map((id) => player(e, id).short).join(' and ');
const prizeOf = (g) => [stakeText(g), g.prize].filter(Boolean).join('. ') || 'Bragging rights';

function gameResult(e, round, res, side, g) {
  const over = round.final;
  if (g.id === 'snake') {
    const x = snake(round, side);
    const list = x.takes.map((t) => `hole ${t.hole} ${t.player ? player(e, t.player).short : 'not settled'}`).join(', ');
    if (x.unclear) return { head: 'Who finished last?', body: `${names(e, x.unclear.on)} three-putted hole ${x.unclear.hole}. Open that hole and choose who holed out last.` };
    if (!x.holder) return { head: over ? 'Nobody three-putted' : 'No snake yet', body: over ? 'No drinks owed.' : 'Waiting for the first three-putt.' };
    return { head: over ? `${names(e, [x.holder])} buys the first round` : `${names(e, [x.holder])} has the snake`, body: `Taken on: ${list}.` };
  }
  if (g.id === 'ctp' || g.id === 'greenie') {
    const x = closest(round, res, side, g.hole, g.id === 'greenie');
    const list = x.entries.map((t) => `${player(e, t.id).short} ${feet(t.inches)}${t.ok === null ? ' (score needed)' : t.ok ? '' : ' (no par)'}`).join(', ');
    return { head: x.winners.length ? `${names(e, x.winners)}${over ? '' : ' leads'}` : over ? 'No winner' : 'Not decided yet', body: list ? `Hole ${g.hole}: ${list}.` : `Hole ${g.hole}. No tee shot measured yet.` };
  }
  if (g.id === 'sandies') {
    const x = sandies(round, res, side);
    return { head: x.winners.length ? `${names(e, x.winners)}${over ? '' : x.winners.length > 1 ? ' level' : ' leads'}` : over ? 'No winner' : 'No sandies yet', body: x.winners.length ? plural(x.count[x.winners[0]], 'sandy', 'sandies') : '' };
  }
  if (g.id === 'skins') {
    const x = skins(round, res);
    return { head: x.winners.length ? `${names(e, x.winners)}${over ? '' : x.winners.length > 1 ? ' level' : ' leads'}` : over ? 'No skins won' : 'No skins yet',
      body: `${x.carry ? (res.complete ? `${plural(x.carry, 'skin')} unclaimed and void.` : `${plural(x.carry, 'skin')} carried into the next hole.`) : ''} ${x.won.length ? `Won: ${x.won.map((w) => `hole ${w.hole} ${player(e, w.player).short}${w.skins > 1 ? ` (${w.skins})` : ''}`).join(', ')}.` : ''}` };
  }
  const x = birdies(round, res);
  return { head: x.total ? plural(x.total, 'birdie') : over ? 'No birdies, no winner' : 'No birdies yet', body: Object.entries(x.count).filter(([, n]) => n).map(([id, n]) => `${player(e, id).short} ${n} (${Math.round((n / x.total) * 100)}% of the pool)`).join(', ') };
}

/** One day's side games at a glance: a row for each golfer. */
function dayTable(e, round, res, side) {
  const snk = snake(round, side), has = (id) => round.games.find((g) => g.id === id);
  const near = has('ctp') ?? has('greenie');
  const cols = [
    has('snake') && ['Putts', (id) => snk.putts[id] || '—'], has('snake') && ['3-putts', (id) => snk.count[id]],
    has('sandies') && ['Sandies', (id) => sandies(round, res, side).count[id]], has('skins') && ['Skins', (id) => skins(round, res).count[id]],
    near && [`Hole ${near.hole}`, (id) => (side?.dist?.[id]?.[near.hole] == null ? '—' : feet(side.dist[id][near.hole]))],
    has('birdies') && ['Birdies', (id) => birdies(round, res).count[id]],
  ].filter(Boolean);
  return html`<div class="scroll"><table class="board day"><caption class="sr">Side games, ${round.course.name}</caption><thead><tr><th scope="col" class="l">Player</th>${cols.map(([c]) => html`<th scope="col">${c}</th>`)}</tr></thead>
    <tbody>${round.teams.flat().map((id) => html`<tr><th scope="row" class="l">${player(e, id).short}${has('snake') && snk.holder === id ? SNAKE : ''}</th>${cols.map(([, f]) => html`<td>${f(id)}</td>`)}</tr>`)}</tbody></table></div>`;
}

export function gameBoards(e, scores, side) {
  return e.rounds.map((r) => {
    const res = computeRound(r, scores[r.id]);
    return html`<section class="games"><h3>${shortDate(r.date)}, ${r.course.name}</h3>${r.games.length ? html`${dayTable(e, r, res, side[r.id])}<ul class="matches stack">${r.games.map((g) => {
      const x = gameResult(e, r, res, side[r.id], g);
      return html`<li><div><strong>${GAMES[g.id].name}</strong><span>${prizeOf(g)}</span></div><div class="right"><strong>${x.head}</strong><span>${x.body}</span></div></li>`;
    })}</ul>` : html`<p class="muted">No side games in this round.</p>`}</section>`;
  });
}

export function games({ edition: e, scores, side }) {
  const used = [...new Set(e.rounds.flatMap((r) => r.games.map((g) => g.id)))];
  return html`<div class="wrap page"><h1>Side games</h1>${subnav('games')}<p class="muted">Separate from the Cup and dinner. Record them on the hole screen while you score.</p>
    ${gameBoards(e, scores, side)}<h2>How they work</h2><dl class="how">${used.map((id) => html`<dt>${GAMES[id].name}</dt><dd>${GAMES[id].how}</dd>`)}</dl></div>`;
}

/** Side-game inputs for one hole, under the score entry. */
function holeGames(e, round, hole, canScore, side = {}) {
  const ids = round.teams.flat();
  const has = (id) => round.games.find((g) => g.id === id && (g.hole == null || g.hole === hole));
  const near = has('ctp') ?? has('greenie');
  const toggle = (kind, id, on, value, label) => html`<button class="chip" aria-pressed="${on ? 'true' : 'false'}" data-act="entry" data-k="${kind}${id}" data-kind="${kind}" data-round="${round.id}" data-player="${id}" data-hole="${hole}" data-value="${on ? '' : value}" ${canScore ? '' : html`disabled`}>${player(e, id).short}${label}</button>`;
  const putts = (id) => side.putts?.[id]?.[hole];
  const three = ids.filter((id) => putts(id) >= 3);
  if (!has('snake') && !has('sandies') && !near) return '';
  return html`<section class="side-entry"><h2>Side games</h2>
    ${has('snake') ? html`<h3>Putts</h3><p class="muted small">From the putting surface only. A gimme counts as a putt. Three or more takes the snake. Tap 4+ again for five or more.</p>
      ${ids.map((id) => html`<div class="putts" role="group" aria-label="${player(e, id).short}, putts"><span>${player(e, id).short}</span>${[0, 1, 2, 3, 4].map((n) => html`<button class="chip" aria-pressed="${putts(id) === n || (n === 4 && putts(id) > 4) ? 'true' : 'false'}" data-act="entry" data-k="putts${id}${n}" data-kind="putts" data-round="${round.id}" data-player="${id}" data-hole="${hole}" data-value="${n === 4 && putts(id) >= 4 ? Math.min(9, putts(id) + 1) : putts(id) === n ? '' : n}" ${canScore ? '' : html`disabled`}>${n < 4 ? n : putts(id) >= 4 ? putts(id) : '4+'}</button>`)}</div>`)}
      ${three.length > 1 ? html`<h3>Who finished last?</h3><p class="muted small">They take the snake.</p><div class="chips">${three.map((id) => html`<button class="chip" aria-pressed="${side.last?.[id]?.[hole] ? 'true' : 'false'}" data-act="last" data-k="last${id}" data-round="${round.id}" data-player="${id}" data-hole="${hole}" ${canScore ? '' : html`disabled`}>${player(e, id).short}</button>`)}</div>` : ''}` : ''}
    ${has('sandies') ? html`<h3>In a greenside bunker</h3><p class="muted small">Counts as a sandy with gross par or better.</p><div class="chips">${ids.map((id) => toggle('bunker', id, side.bunker?.[id]?.[hole], 1, ''))}</div>` : ''}
    ${near ? html`<h3>${GAMES[near.id].name}</h3><p class="muted small">Only tee shots on the green. Leave the rest blank.</p>
      ${canScore ? html`<form data-form="distance" data-round="${round.id}" data-hole="${hole}">${ids.map((id) => {
        const v = side.dist?.[id]?.[hole];
        return html`<fieldset><legend>${player(e, id).short}</legend><label>Feet<input name="${id}.ft" type="number" inputmode="numeric" min="0" max="499" value="${v == null ? '' : Math.floor(v / 12)}"></label><label>Inches<input name="${id}.in" type="number" inputmode="numeric" min="0" max="11" value="${v == null ? '' : v % 12}"></label></fieldset>`;
      })}<button class="btn">Save distances</button></form>` : html`<p>${ids.filter((id) => side.dist?.[id]?.[hole] != null).map((id) => `${player(e, id).short} ${feet(side.dist[id][hole])}`).join(', ') || 'No tee shot measured.'}</p>`}` : ''}</section>`;
}

// ── Administrator ───────────────────────────────────────────────────────────
export function admin({ edition: live, scores: liveScores, private: hidden, me, arcs }, draft, log) {
  if (me?.role !== 'admin') return html`<div class="wrap page"><h1>Tournament administrator</h1><p>Sign in to edit the tournament.</p><button class="btn" data-act="signin">Sign in</button></div>`;
  const e = draft?.edition ?? live, scores = draft?.scores ?? liveScores;
  const st = computeStandings(e, scores);
  const f = (path, label, value, attrs = '') => html`<label>${label}<input name="${path}" value="${value}" ${attrs}></label>`;
  const num = html`type="number" step="any" inputmode="decimal"`, int = html`type="number" step="1" inputmode="numeric"`;
  const opts = (list, sel) => list.map(([v, t]) => html`<option value="${v}" ${String(v) === String(sel ?? '') ? html`selected` : ''}>${t}</option>`);
  const former = [...new Map(arcs.flatMap((a) => a.edition.players).map((p) => [p.id, p])).values()].filter((p) => !e.players.some((x) => x.id === p.id));
  const people = e.players.map((p) => [p.id, p.short]);
  const file = (path, label, id, accept) => html`<div class="file"><label>${label}<input type="file" data-upload="${path}" accept="${accept}"></label>
    ${id ? html`<span>${photo(id, 'Current photo', 'thumb')} <button type="button" class="link" data-act="remove-file" data-path="${path}">Remove</button></span>` : html`<span class="muted">None yet</span>`}</div>`;
  const IMG = 'image/jpeg,image/png,image/webp';
  return html`<div class="wrap page admin"><h1>Tournament administrator</h1>
    <p class="muted">Editing ${e.year}. Results are recalculated from the gross scores, so any change here updates every match and the leaderboard. To correct a score in a finalized round, reopen the round, fix it in <a href="#/score">Live scoring</a>, then finalize it again.</p>
    <ul class="matches">${live.rounds.map((r) => html`<li><div><strong>${r.name}</strong><span>${r.course.name}</span></div><div class="right"><strong>${r.final ? 'Final' : 'Open'}</strong>${r.final ? html`<button class="link" data-act="reopen" data-round="${r.id}">Reopen</button>` : ''}</div></li>`)}</ul>
    <form data-form="edition" novalidate>
      <details open><summary>Tournament</summary><div class="grid">
        ${f('name', 'Name', e.name)}${f('ordinal', 'Edition', e.ordinal)}${f('location', 'Location', e.location)}${f('address', 'Address', e.address)}${f('tagline', 'Tagline', e.tagline)}
        ${f('startDate', 'First day', e.startDate, html`type="date"`)}${f('endDate', 'Last day', e.endDate, html`type="date"`)}${f('tees', 'Tees', e.tees)}${f('club', 'Golf club', e.club)}${f('timeZone', 'Time zone', e.timeZone)}${f('guide', 'Trip guide (link or file in assets)', e.guide)}${f('ratingsNote', 'Note about ratings', e.ratingsNote)}</div></details>
      <details><summary>Players and handicaps</summary>${e.players.map((p, i) => html`<div class="grid three">${f(`players.${i}.name`, 'Full name', p.name)}${f(`players.${i}.short`, 'Short name', p.short)}${f(`players.${i}.index`, 'Handicap Index', p.index, num)}<button type="button" class="link" data-act="remove-player" data-i="${i}">Remove ${p.short || 'player'}</button></div>`)}
        <div class="inline"><label>Add a player<select id="add-player"><option value="">Someone new</option>${former.map((p) => html`<option value="${p.id}">${p.name}</option>`)}</select></label><button type="button" class="btn ghost" data-act="add-player">Add</button></div><p class="muted small">Choosing someone who has played before keeps their career statistics together.</p>
        <div class="grid">${f('allowance', 'Allowance %', e.allowance, num)}
        <label>Rounding<select name="strokeMethod">${opts([['difference', 'Subtract, then round once (official)'], ['whs', 'Round, then subtract (USGA)']], e.strokeMethod)}</select></label></div>
        <button type="button" class="btn ghost" data-act="recalc">Recalculate match strokes for every round</button><p class="muted small">Strokes update by themselves when you change an Index, rating, slope or pairing. Use this button to undo strokes typed in by hand. Nothing changes until you save, and finalized rounds keep theirs.</p></details>
      ${e.rounds.map((r, i) => {
        const P = `rounds.${i}`, c = r.course;
        return html`<details><summary>${r.name}: ${c.name}</summary>
          <div class="grid">${f(`${P}.name`, 'Round name', r.name)}${f(`${P}.date`, 'Date', r.date, html`type="date"`)}${f(`${P}.time`, 'Tee time (course local)', r.time, html`type="time"`)}
          ${f(`${P}.course.name`, 'Course', c.name)}${f(`${P}.course.short`, 'Short name', c.short)}${f(`${P}.course.designer`, 'Designed by', c.designer)}${f(`${P}.course.par`, 'Par', c.par, int)}${f(`${P}.course.rating`, 'Rating', c.rating, num)}${f(`${P}.course.slope`, 'Slope', c.slope, int)}${f(`${P}.course.cardUrl`, 'Scorecard link', c.cardUrl)}<label class="span">About the course<textarea name="${P}.course.note" rows="2">${c.note}</textarea></label></div>
          <h3>Pairings and match strokes</h3>${r.teams.map((t, s) => html`<div class="grid pair">${t.map((id, j) => html`<label>Team ${s + 1}<select name="${P}.teams.${s}.${j}">${opts(people, id)}</select></label>`)}</div>`)}
          <div class="grid four">${e.players.map((p) => f(`${P}.strokes.${p.id}`, `${p.short} strokes`, r.strokes[p.id] ?? 0, int))}</div>
          <h3>Holes</h3><div class="holes"><b>Hole</b><b>Par</b><b>SI</b>${c.pars.map((par, h) => html`<span>${h + 1}</span><input name="${P}.course.pars.${h}" ${int} value="${par}" aria-label="Hole ${h + 1} par"><input name="${P}.course.si.${h}" ${int} value="${c.si[h]}" aria-label="Hole ${h + 1} stroke index">`)}</div>
          ${file(`${P}.photo`, 'Course photo', r.photo, IMG)}
          <h3>Side games</h3>${Object.entries(GAMES).map(([id, G]) => {
            const g = r.games.find((x) => x.id === id);
            return html`<div class="grid game-edit"><label class="check"><input type="checkbox" data-game="${i}.${id}" ${g ? html`checked` : ''}> ${G.name}</label>${G.hole ? html`<label>Hole<input data-game-hole="${i}.${id}" ${int} value="${g?.hole ?? ''}"></label>` : ''}${id === 'snake' ? '' : html`<label>${id === 'skins' ? '$ a skin' : id === 'birdies' ? '$ each into the pool' : '$ from each other golfer'}<input data-game-stake="${i}.${id}" inputmode="decimal" value="${g?.stake ? g.stake / 100 : ''}" placeholder="None"></label>`}<label>${id === 'snake' ? 'Stake' : 'Other prize'}<input data-game-prize="${i}.${id}" value="${g?.prize ?? ''}" placeholder="Bragging rights"></label></div>`;
          })}<p><button type="button" class="link" data-act="remove-round" data-i="${i}">Remove this round</button></p></details>`;
      })}
      <p><button type="button" class="btn ghost" data-act="add-round">Add a round</button></p>
      <details><summary>Itinerary notes</summary>${e.notes.map((n, i) => html`<div class="grid note-edit">${f(`notes.${i}.date`, 'Date', n.date, html`type="date"`)}${f(`notes.${i}.title`, 'Title', n.title)}<label class="span">Details<textarea name="notes.${i}.detail" rows="3">${n.detail}</textarea></label><button type="button" class="link" data-act="remove-note" data-i="${i}">Remove this note</button></div>`)}
        <button type="button" class="btn ghost" data-act="add-note">Add a note</button></details>
      <details><summary>House rules</summary><label>One rule a line, starting with its name and a colon<textarea name="houseRules" rows="14">${e.houseRules}</textarea></label></details>
      <details><summary>Points and tiebreakers</summary><div class="grid three">${f('points.win', 'Win', e.points.win, num)}${f('points.tie', 'Tie', e.points.tie, num)}${f('points.loss', 'Loss', e.points.loss, num)}</div>
        <div class="grid three">${[0, 1, 2].map((i) => html`<label>Tiebreaker ${i + 1}<select name="tiebreakers.${i}">${opts([['', 'None'], ['differential', 'Hole differential'], ['net', 'Total net score'], ['putting', 'Putting contest']], e.tiebreakers[i])}</select></label>`)}</div></details>
      <details><summary>Branding, photos and recap</summary>${file('logo', 'Logo (shown on dark green)', e.logo, IMG)}${file('heroPhoto', 'Home page photo', e.heroPhoto, IMG)}${file('groupPhoto', 'Group photo', e.groupPhoto, IMG)}${file('championPhoto', 'Champion photo', e.championPhoto, IMG)}
        <label>Recap<textarea name="recap" rows="6" placeholder="Optional. Results and statistics are added by themselves.">${e.recap}</textarea></label></details>
      <details ${st.complete ? html`open` : ''}><summary>Confirm the champion</summary>
        <p>${st.complete ? `Calculated winner: ${st.rows.filter((r) => r.rank === 1).map((r) => r.player.short).join(' and ')}${st.rows[0].tiedRank ? ' (still level, so record the putting contest)' : ''}.` : 'Available once every round is finalized. Until then the record stays blank.'}</p>
        <div class="grid four">${e.players.map((_, i) => html`<label>Putting contest ${i + 1}<select name="puttingOrder.${i}">${opts([['', 'Not needed'], ...people], e.puttingOrder[i])}</select></label>`)}</div>
        <label>Champion<select name="championId" ${st.complete || e.championId ? '' : html`disabled`}>${opts([['', 'Not confirmed'], ...people], e.championId)}</select></label></details>
      <div class="savebar"><button class="btn">Save changes</button><button type="button" class="link" data-act="discard">Discard changes</button><span id="save-msg" role="alert"></span></div>
    </form>
    <h2>Website</h2><p>${hidden ? 'Private: only people with the passcode can see scores and results. The course and pairing details built into the website itself stay public.' : 'Anyone with the link can follow along. Only people with the passcode can enter scores.'}</p><button class="btn ghost" data-act="privacy">${hidden ? 'Let anyone with the link watch' : 'Make the tournament private'}</button>
    <form data-form="new-edition" class="inline"><label>Start a new edition<input name="year" ${int} value="${e.year + 1}"></label><button class="btn ghost">Create</button></form><p class="muted small">Copies the players, courses and rules. Every earlier year stays in the archive.</p>
    <form data-form="switch-edition" class="inline"><label>Edition shown on the website<select name="id">${[...arcs].reverse().map(({ edition: x }) => html`<option value="${x.id}" ${x.id === live.id ? html`selected` : ''}>${x.year}</option>`)}</select></label><button class="btn ghost">Switch</button></form>
    <p><button class="btn ghost" data-act="backup">Download a backup of everything</button></p>
    <h2>Change log</h2>${log?.length ? html`<ul class="log">${log.map((x) => html`<li>${x.note ? html`<b>${x.note}</b>${x.round_id ? `, ${e.rounds.find((r) => r.id === x.round_id)?.course.short}` : ''}` : html`<b>${player(e, x.player_id)?.short ?? x.player_id}</b>, ${e.rounds.find((r) => r.id === x.round_id)?.course.short ?? x.round_id} hole ${x.hole}: ${{ gross: '', putts: 'putts ', last: 'last to finish ', bunker: 'bunker ', dist: 'tee shot ' }[x.kind]}${x.value == null ? 'cleared' : x.kind === 'dist' ? feet(x.value) : ['bunker', 'last'].includes(x.kind) ? 'yes' : x.value}`} <span class="muted">by ${x.by}, ${new Date(x.at).toLocaleString()}</span></li>`)}</ul>` : html`<p class="muted">Nothing has changed yet.</p>`}</div>`;
}
