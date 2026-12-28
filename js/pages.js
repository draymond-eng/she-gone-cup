// The pages around the scoring: statistics, activity, scenarios, players, photos, ledger and the archive.
import { html } from './html.js';
import { computeRound, computeStandings, teamName } from './scoring.js';
import { feet, GAMES, snake } from './sidegames.js';
import { activity as feed, careers, CATEGORIES, money, records as allRecords, scenarios as work, settle, splitCents, tournamentStats, winnings } from './stats.js';
import { mediaUrl } from './store.js';
import { boards, dateRange, fullCard, gameBoards, longDate, matchStatus, photo, player, plural, pts, signed, snakeNow } from './views.js';

const wlt = (r) => `${r.won ?? r.w}-${r.lost ?? r.l}-${r.tied ?? r.t}`;
const and = (list) => (list.length < 3 ? list.join(' and ') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);
const names = (e, ids) => and(ids.map((id) => player(e, id)?.short ?? '?'));
const page = (title, body) => html`<div class="wrap page"><h1>${title}</h1>${body}</div>`;
const SUB = [['leaderboard', 'Leaderboard'], ['stats', 'Statistics'], ['activity', 'Activity'], ['scenarios', 'Scenarios'], ['games', 'Side games']];
export const subnav = (at) => html`<nav class="sub" aria-label="Tournament">${SUB.map(([id, t]) => html`<a href="#/${id}" ${id === at ? html`aria-current="page"` : ''}>${t}</a>`)}</nav>`;
const points = (n) => `${pts(n)} ${n > 0 && n <= 1 ? 'point' : 'points'}`;
const inRound = (r, id) => (r.teams.flat().includes(id) ? r.strokes[id] : '–');
const toPar = (n) => (n === 0 ? 'E' : signed(n));

// ── Live statistics ─────────────────────────────────────────────────────────
function leaders(arc) {
  const e = arc.edition, t = tournamentStats(arc), holder = snakeNow(e, arc.side);
  const row = (title, how, ids, value) => html`<li><div><strong>${title}</strong><span>${how}</span></div><div class="right"><strong>${ids.length ? names(e, ids) : '—'}</strong><span>${ids.length ? value : 'Nobody yet'}</span></div></li>`;
  const best = (title, how, l) => row(title, how, l.ids, l.ids.length ? `${l.value}, ${and([...new Set(l.rows.map((r) => r.round.course.short))])}` : '');
  return html`<ul class="matches">
    ${row('Best Ball MVP', 'Most holes won for the team alone', t.mvp.ids, plural(t.mvp.value, 'hole'))}
    ${row('Putting leader', 'Fewest total putts', t.putting.ids, `${plural(t.putting.value, 'putt')} over ${plural(t.putting.holes, 'hole')}`)}
    ${row('Birdie leader', 'Most gross birdies', t.birdies.ids, plural(t.birdies.value, 'birdie'))}
    ${best('Best net round', 'All 18 holes', t.net)}${best('Best gross round', 'All 18 holes', t.gross)}
    ${row('Most skins', 'Net skins', t.skins.ids, plural(t.skins.value, 'skin'))}
    ${row('Most three-putts', 'Three or more on a hole', t.threePutts.ids, plural(t.threePutts.value, 'three-putt'))}
    ${e.rounds.some((r) => !r.final) ? row('Snake holder now', 'In the round being played', holder ? [holder] : [], 'Has the Snake') : ''}
    ${t.pins.map((p) => row(p.game === 'ctp' ? 'Closest to the pin' : 'Greenie', `${p.round.course.short}, hole ${p.hole}`, p.ids, p.ids.length ? feet(p.inches) : ''))}</ul>`;
}
function statTable(arc) {
  const t = tournamentStats(arc), st = computeStandings(arc.edition, arc.scores, { provisional: true });
  const cols = [['W-L-T', (p, r) => wlt(r)], ['Won alone', (p) => p.solo], ['Birdies', (p) => p.birdies], ['Eagles', (p) => p.eagles], ['Pars', (p) => p.pars], ['Putts', (p) => p.putts || '–'], ['3-putts', (p) => p.threePutts], ['Skins', (p) => p.skins]];
  return html`<div class="scroll"><table class="board stats"><thead><tr><th scope="col" class="l">Player</th>${cols.map(([c]) => html`<th scope="col">${c}</th>`)}</tr></thead>
    <tbody>${st.rows.map((r) => { const p = t.players.find((x) => x.id === r.player.id); return html`<tr><th scope="row" class="l">${r.player.short}</th>${cols.map(([, f]) => html`<td>${p.played ? f(p, r) : '–'}</td>`)}</tr>`; })}</tbody></table></div>`;
}
export const stats = ({ now }) => page('Statistics', html`${subnav('stats')}<p class="muted">Live, from every score and putt entered so far, including rounds still being played.</p>
  ${leaders(now)}<p class="muted small">MVP counts holes where one golfer's net score won the hole and their partner's would not have. Putting compares golfers with the most holes recorded.</p>
  <h2>Every golfer</h2>${statTable(now)}<p><a class="more" href="#/games">Side game winners</a></p>`);

// ── Activity ────────────────────────────────────────────────────────────────
const feedList = (items) => html`<ol class="feed">${items.map((x) => html`<li class="f-${x.kind}"><strong>${x.text}</strong><span>${x.round.course.name}, hole ${x.hole}, ${x.round.name}</span></li>`)}</ol>`;
export function activity({ now }) {
  const items = feed(now);
  return page('Activity', html`${subnav('activity')}${items.length ? feedList(items) : html`<p class="muted">Birdies, lead changes, the Snake and match results appear here as scores go in.</p>`}`);
}
export const latest = (arc, n) => { const items = feed(arc).slice(0, n); return items.length ? html`<section class="wrap"><h2>Latest</h2>${feedList(items)}<a class="more" href="#/activity">All activity</a></section>` : ''; };

// ── Scenarios ───────────────────────────────────────────────────────────────
const NEXT = { net: 'the lowest total net score', putting: 'an individual putting contest' };
export function scenarios({ now }) {
  const e = now.edition, s = work(now);
  let body;
  if (s.stage === 'done') {
    const top = s.st.rows.filter((r) => r.rank === 1).map((r) => r.player.id);
    body = html`<p class="lead">${e.championId ? `${player(e, e.championId).name} is the ${e.year} champion.` : top.length > 1 ? `${names(e, top)} are level after every tiebreaker. An individual putting contest decides it.` : `${names(e, top)} finished first. The champion is named once it is confirmed on the Administrator page.`}</p>`;
  } else if (s.stage === 'played') {
    const top = s.st.rows.filter((r) => r.rank === 1).map((r) => r.player.id);
    body = html`<p class="lead">Every score is in. ${names(e, top)} ${top.length > 1 ? 'are level at the top' : 'finishes first'} once ${s.round.name} is finalized.</p>`;
  } else if (s.stage === 'early') {
    body = html`<p class="lead">${s.out.length ? `${names(e, s.alive.map((r) => r.player.id))} can still win.` : 'Everyone can still win the Cup.'}</p>${s.out.length ? html`<p>${names(e, s.out.map((r) => r.player.id))} cannot catch up on points.</p>` : ''}
      <p class="muted">With ${plural(s.left, 'round')} to go there are too many ways it could finish to list. Once only the final round is left, this page shows exactly what each golfer needs.</p>`;
  } else {
    const nets = s.players.filter((p) => p.alive).map((p) => p.row).sort((a, b) => a.net - b.net);
    const tied = s.players.some((p) => p.ties.length);
    body = html`<p class="muted">${s.res.started ? `${s.round.name} is under way. These update with every hole.` : `Before ${s.round.name}: ${teamName(e, s.round, 0)} vs ${teamName(e, s.round, 1)}.`}</p>
      <div class="cards">${s.players.map((p) => html`<article class="${p.alive ? '' : 'faded'}"><h2>${p.player.short}</h2><p class="muted">${points(p.row.points)}, ${signed(p.row.differential)} differential</p>
        ${p.clinched ? html`<p><strong>Has already won the Cup.</strong></p>` : !p.alive ? html`<p>Cannot win the Cup.</p>` : html`
          ${p.win ? html`<p><strong>Wins the Cup if</strong> ${p.win}.</p>` : html`<p>Cannot win outright.</p>`}
          ${p.ties.map((t) => html`<p><strong>Level with ${t.who} if</strong> ${t.when}.</p>`)}`}</article>`)}</div>
      <p class="muted small">Margins are the 18-hole differential, which keeps counting after a match is decided.</p>
      ${tied && s.next ? html`<h2>If players finish level</h2><p>Points come first, then ${e.tiebreakers[0] === 'differential' ? 'hole differential, then ' : ''}${NEXT[s.next]}${s.next === 'net' && e.tiebreakers.includes('putting') ? ', then an individual putting contest' : ''}.</p>
        ${s.next === 'net' ? html`<p>Net totals before ${s.round.name}: ${nets.map((r) => `${r.player.short} ${r.net}`).join(', ')}.</p>` : ''}` : ''}`;
  }
  return page('What it takes', html`${subnav('scenarios')}${body}`);
}

// ── Players ─────────────────────────────────────────────────────────────────
const place = (f) => (f.champion ? 'Champion' : `${f.tied ? 'T' : ''}${f.rank}${['th', 'st', 'nd', 'rd'][f.rank % 100 > 10 && f.rank % 100 < 14 ? 0 : f.rank % 10] ?? 'th'}`);
export function players({ edition: e, arcs }, [id]) {
  const all = careers(arcs), c = all.find((x) => x.id === id);
  if (c) {
    const best = (f, k) => (f ? html`${f[k]} <small>${toPar(f[k] - f.round.course.par)}, ${f.round.course.short} ${f.edition.year}</small>` : '–');
    const facts = [['Handicap Index', c.player.index.toFixed(1)], ['Championships', c.titles.length ? `${c.titles.length} (${c.titles.join(', ')})` : 0], ['Career record', wlt(c)], ['Tournaments', c.appearances],
      ['Best gross round', best(c.bestGross, 'gross')], ['Best net round', best(c.bestNet, 'net')], ['Birdies', c.birdies], ['Eagles', c.eagles], ['Three-putts', c.threePutts], ['Snake losses', c.snakes], ['Dinners paid', c.dinners]];
    const here = e.players.some((p) => p.id === c.id);
    return html`<div class="wrap page"><p><a class="more" href="#/players">All players</a></p><h1>${c.player.name}</h1>
      <dl class="facts">${facts.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl><p class="muted small">Career totals count finalized rounds. The career record is wins, losses and ties.</p>
      <h2>With each teammate</h2>${c.mates.length ? html`<ul class="matches">${c.mates.map((m) => html`<li><strong>${all.find((x) => x.id === m.id)?.player.name}</strong><strong>${wlt(m)}</strong></li>`)}</ul>` : html`<p class="muted">Nothing yet.</p>`}
      <h2>Tournament finishes</h2>${c.finishes.length ? html`<ul class="matches">${c.finishes.map((f) => html`<li><div><strong><a href="#/champions/${f.id}">${f.year}</a></strong><span>${points(f.points)}, ${signed(f.differential)}</span></div><strong>${place(f)}</strong></li>`)}</ul>` : html`<p class="muted">Shown once every round of a tournament is final.</p>`}
      ${here ? html`<h2>${e.year} match strokes</h2><ul class="matches">${e.rounds.map((r) => html`<li><strong>${r.course.name}</strong><strong>${inRound(r, c.id)}</strong></li>`)}</ul>` : ''}</div>`;
  }
  const past = all.filter((x) => !e.players.some((p) => p.id === x.id));
  return html`<div class="wrap page"><h1>Players</h1><p class="muted">Tap a name for career statistics.</p>
    <div class="cards">${e.players.map((p) => html`<article><h2><a href="#/players/${p.id}">${p.name}</a></h2><p>Handicap Index <strong>${p.index.toFixed(1)}</strong></p>
      <dl>${e.rounds.map((r) => html`<div><dt>${r.course.short}</dt><dd>${inRound(r, p.id)}</dd></div>`)}</dl></article>`)}</div>
    <p class="muted small">The numbers under each course are match strokes, received relative to the lowest course handicap. They are not course handicaps, and teams have no combined handicap.</p>
    ${past.length ? html`<h2>Past players</h2><ul class="plain">${past.map((x) => html`<li><a href="#/players/${x.id}">${x.player.name}</a></li>`)}</ul>` : ''}
    <h2>Courses</h2><ul class="matches">${e.rounds.map((r) => html`<li><div><strong>${r.course.name}</strong><span>${r.course.designer}</span></div><div class="right"><strong>Par ${r.course.par}</strong><span>Rating ${r.course.rating.toFixed(1)}, slope ${r.course.slope}</span>${r.course.cardUrl ? html`<br><a href="${r.course.cardUrl}" target="_blank" rel="noopener">Resort scorecard</a>` : ''}</div></li>`)}</ul>
    ${e.ratingsNote ? html`<p class="muted small">${e.ratingsNote}</p>` : ''}</div>`;
}

// ── Photos and videos ───────────────────────────────────────────────────────
const mediaGrid = (list, me) => html`<ul class="gallery">${list.map((m) => html`<li>${m.mime.startsWith('video/')
  ? html`<video controls playsinline preload="metadata" src="${mediaUrl(m.name)}"></video>` : html`<a href="${mediaUrl(m.name)}" target="_blank" rel="noopener"><img loading="lazy" src="${mediaUrl(m.name)}" alt="${m.caption || `Photo by ${m.by}`}"></a>`}
  <p>${m.caption ? html`${m.caption} ` : ''}<span class="muted">${m.by}</span>${me && (me.role === 'admin' || me.who === m.by) ? html` <button class="link" data-act="remove-media" data-name="${m.name}">Remove</button>` : ''}</p></li>`)}</ul>`;
/** Grouped by round, in playing order, with anything off the course last. */
const mediaByRound = (e, list, me) => [...e.rounds.map((r) => [`${r.name}, ${r.course.name}`, list.filter((m) => m.round_id === r.id)]), ['Around the trip', list.filter((m) => !e.rounds.some((r) => r.id === m.round_id))]]
  .filter(([, l]) => l.length).map(([t, l]) => html`<h2>${t}</h2>${mediaGrid(l, me)}`);
export function photos({ edition: cur, arcs, me }, [year]) {
  const arc = arcs.find((a) => a.edition.id === year) ?? arcs.find((a) => a.edition.id === cur.id), e = arc.edition;
  return page('Photos', html`${arcs.length > 1 ? html`<nav class="sub" aria-label="Year">${[...arcs].reverse().map((a) => html`<a href="#/photos/${a.edition.id}" ${a === arc ? html`aria-current="page"` : ''}>${a.edition.year}</a>`)}</nav>` : ''}
    ${me && e.id === cur.id ? html`<form data-form="media" class="panel"><label>Add photos or videos<input type="file" name="files" multiple required accept="image/*,video/mp4,video/quicktime,video/webm"></label>
      <div class="grid"><label>Where was it?<select name="round"><option value="">Around the trip</option>${e.rounds.map((r) => html`<option value="${r.id}">${r.course.name}</option>`)}</select></label><label>Caption<input name="caption" maxlength="200" placeholder="Optional"></label></div>
      <button class="btn">Upload</button><p class="muted small">Videos can be up to 50 MB, about 30 seconds from most phones.</p></form>` : e.id === cur.id ? html`<p><button class="btn" data-act="signin">Sign in to add photos</button></p>` : ''}
    ${e.groupPhoto ? html`<h2>${e.year} group photo</h2>${photo(e.groupPhoto, `${e.year} group photo`, 'wide')}` : ''}${e.championPhoto ? html`<h2>${e.year} champion</h2>${photo(e.championPhoto, `${e.year} champion`, 'wide')}` : ''}
    ${arc.media.length ? mediaByRound(e, arc.media, me) : html`<p class="muted">No ${e.year} photos yet.</p>`}`);
}

// ── Ledger ──────────────────────────────────────────────────────────────────
export function ledger({ edition: cur, arcs, side, scores, me, ledger: book }, [a, b, c]) {
  if (!me) return page('Ledger', html`<p>Shared costs and wagers are only shown to the golfers.</p><button class="btn" data-act="signin">Sign in</button>`);
  if (!book) return page('Ledger', html`<p class="muted">Opening the ledger. It needs signal the first time.</p>`);
  const arc = arcs.find((x) => x.edition.id === a) ?? arcs.find((x) => x.edition.id === cur.id), e = arc.edition;
  const mine = [...winnings(arc).reverse(), ...book.entries.filter((x) => x.edition_id === e.id)], costs = mine.filter((x) => x.category !== 'payment');
  const { balance, transfers } = settle(mine);
  const share = (id) => costs.reduce((t, x) => { const i = x.shares.indexOf(id); return i < 0 ? t : t + splitCents(x.cents, x.shares.length)[i]; }, 0);
  const paid = (id) => costs.filter((x) => x.payer === id).reduce((t, x) => t + x.cents, 0);
  // Wagers the results have already decided but nobody has priced.
  const todo = e.id !== cur.id ? [] : e.rounds.flatMap((r) => {
    const res = computeRound(r, scores[r.id]), has = (k) => mine.some((x) => x.category === k && x.round_id === r.id), out = [];
    if (res.complete && res.dinner.state === 'owed' && !has('dinner')) out.push({ r, k: 'dinner', ids: r.teams[res.dinner.team], text: 'dinner' });
    const holder = r.final && r.games.some((g) => g.id === 'snake') && snake(r, side[r.id]).holder;
    if (holder && !has('drinks')) out.push({ r, k: 'drinks', ids: [holder], text: 'the first round of drinks' });
    return out;
  });
  const pre = a === 'add' ? todo.find((t) => t.k === b && t.r.id === c) : null;
  const self = e.players.find((p) => p.short === me.who)?.id;
  return page('Ledger', html`${arcs.length > 1 ? html`<nav class="sub" aria-label="Year">${[...arcs].reverse().map((x) => html`<a href="#/ledger/${x.edition.id}" ${x === arc ? html`aria-current="page"` : ''}>${x.edition.year}</a>`)}</nav>` : ''}
    <h2>Who owes whom</h2>${transfers.length ? html`<ul class="matches">${transfers.map((t) => html`<li><div><strong>${names(e, [t.from])} owes ${names(e, [t.to])}</strong><span>${money(t.cents)}</span></div>${e.id === cur.id ? html`<button class="btn ghost" data-act="settle" data-from="${t.from}" data-to="${t.to}" data-cents="${t.cents}">Mark paid</button>` : ''}</li>`)}</ul>` : html`<p class="muted">${costs.length ? 'Everyone is settled up.' : 'Nothing has been added yet.'}</p>`}
    ${todo.length ? html`<h2>Wagers to add</h2><ul class="matches">${todo.map((t) => html`<li><div><strong>${names(e, t.ids)} ${t.ids.length > 1 ? 'owe' : 'owes'} ${t.text}</strong><span>${t.r.course.name}</span></div><a class="btn ghost" href="#/ledger/add/${t.k}/${t.r.id}">Add bill</a></li>`)}</ul>` : ''}
    ${e.id === cur.id ? html`<form data-form="ledger" class="panel" id="ledger-form"><h2>Add a cost or wager</h2>
      <div class="grid"><label>What for?<select name="category">${Object.entries(CATEGORIES).filter(([k]) => k !== 'payment').map(([k, t]) => html`<option value="${k}" ${pre?.k === k ? html`selected` : ''}>${t}</option>`)}</select></label>
      <label>Amount<input name="amount" inputmode="decimal" placeholder="$" required></label></div><label>Description<input name="note" maxlength="200"></label>
      <div class="grid"><label>Round<select name="round"><option value="">Whole trip</option>${e.rounds.map((r) => html`<option value="${r.id}" ${pre?.r === r ? html`selected` : ''}>${r.course.name}</option>`)}</select></label>
      <label>Who paid?<select name="payer">${e.players.map((p) => html`<option value="${p.id}" ${p.id === self ? html`selected` : ''}>${p.short}</option>`)}</select></label></div>
      <p class="label">Split equally between</p><div class="checks">${e.players.map((p) => html`<label class="check"><input type="checkbox" name="shares" value="${p.id}" ${!pre || pre.ids.includes(p.id) ? html`checked` : ''}> ${p.short}</label>`)}</div>
      <p class="muted small">Side games with a dollar stake add themselves once the round is final, so leave those out here.</p><button class="btn">Add to the ledger</button></form>` : ''}
    ${costs.length ? html`<h2>By golfer</h2><div class="scroll"><table class="board stats"><thead><tr><th scope="col" class="l">Player</th><th scope="col">Paid</th><th scope="col">Share</th><th scope="col">Balance</th></tr></thead><tbody>${e.players.map((p) => html`<tr><th scope="row" class="l">${p.short}</th><td>${money(paid(p.id))}</td><td>${money(share(p.id))}</td><td>${balance[p.id] > 0 ? '+' : ''}${money(balance[p.id] ?? 0)}</td></tr>`)}</tbody></table></div><p class="muted small">A plus balance is money owed to that golfer, after repayments.</p>` : ''}
    ${mine.length ? html`<h2>Every entry</h2><ul class="matches">${mine.map((x) => html`<li><div><strong>${x.category === 'payment' ? `${names(e, [x.payer])} paid ${names(e, x.shares)} back` : x.note || CATEGORIES[x.category]}</strong><span>${x.worked ? `${e.rounds.find((r) => r.id === x.round_id).course.short}. ${names(e, [x.payer])} wins it from ${x.shares.length === e.players.length ? 'the pool' : names(e, x.shares)}. Worked out from the scores.` : html`${x.category === 'payment' ? '' : `${x.note ? `${CATEGORIES[x.category]}. ` : ''}${x.round_id ? `${e.rounds.find((r) => r.id === x.round_id)?.course.short}. ` : ''}${names(e, [x.payer])} paid, for ${x.shares.length === e.players.length ? 'everyone' : names(e, x.shares)}. `}Added by ${x.by}.`}</span></div>
      <div class="right"><strong>${money(x.cents)}</strong>${x.worked ? '' : html`<button class="link" data-act="remove-ledger" data-id="${x.id}">Remove</button>`}</div></li>`)}</ul>` : ''}`);
}

// ── Hall of Champions and yearly recaps ─────────────────────────────────────
function summary({ edition: e, scores }, st) {
  const out = [], champ = st.rows.find((r) => r.player.id === e.championId);
  if (champ) out.push(`${champ.player.name} won the ${e.year} ${e.name.replace(/^The /, '')} with ${points(champ.points)} and a ${signed(champ.differential)} hole differential.`);
  e.rounds.forEach((r, i) => { const o = r.final && st.results[i].official; if (o) out.push(o.winner === 'half' ? `${teamName(e, r, 0)} and ${teamName(e, r, 1)} halved at ${r.course.name}.` : `${teamName(e, r, o.winner)} beat ${teamName(e, r, 1 - o.winner)} ${o.text} at ${r.course.name}.`); });
  return out.join(' ');
}
export function champions({ arcs, me }, [year]) {
  const one = arcs.find((a) => a.edition.id === year);
  if (one) {
    const e = one.edition, st = computeStandings(e, one.scores), champ = player(e, e.championId), text = summary(one, st);
    return html`<div class="wrap page"><p><a class="more" href="#/champions">Hall of Champions</a></p><p class="kicker">${e.ordinal}</p><h1>${e.year} recap</h1><p class="muted">${dateRange(e)}, ${e.location}</p>
      ${photo(e.championPhoto, `${champ?.name ?? e.year} champion`, 'wide')}${champ ? html`<p class="kicker">Champion</p><h2 class="big"><a href="#/players/${champ.id}">${champ.name}</a></h2>` : html`<p>The champion has not been decided.</p>`}
      ${text ? html`<p class="lead">${text}</p>` : ''}${e.recap ? html`<p class="pre">${e.recap}</p>` : ''}
      ${photo(e.groupPhoto, `${e.year} group photo`, 'wide')}<h2>Final standings</h2>${boards(e, one.scores, one.side)}<h2>Tournament leaders</h2>${leaders(one)}
      <h2>Side games</h2>${gameBoards(e, one.scores, one.side)}<h2>Scorecards</h2>${e.rounds.map((r) => html`<details><summary>${r.course.name}</summary>${fullCard(e, r, computeRound(r, one.scores[r.id]))}</details>`)}
      ${one.media.length ? html`${mediaByRound(e, one.media, null)}<a class="more" href="#/photos/${e.id}">All ${e.year} photos</a>` : ''}</div>`;
  }
  return html`<div class="wrap page"><h1>Hall of Champions</h1><ol class="hall">${[...arcs].reverse().map(({ edition: e, scores }) => {
    const champ = player(e, e.championId), row = champ && computeStandings(e, scores).rows.find((r) => r.player === champ);
    return html`<li><a href="#/champions/${e.id}">${photo(e.championPhoto, champ?.name ?? '', 'wide')}<span class="yr">${e.year}</span><strong class="${champ ? '' : 'tbd'}">${champ?.name ?? 'To be decided'}</strong>
      <span>${e.location}</span>${row ? html`<span>${points(row.points)}, ${signed(row.differential)} differential, ${wlt(row)} in matches</span>` : ''}<span class="more">${e.year} recap</span></a></li>`;
  })}</ol><p><a class="more" href="#/records">All-time records</a></p>
    <h2>Traditions</h2><ul class="plain"><li>The perpetual trophy, engraved each year</li><li>The champion's hat, worn by one golfer only</li><li>The annual group photo</li><li>The champion's name, kept on this page for good</li><li>Tournament merchandise for each edition</li></ul></div>`;
}

export function records({ arcs, me, ledger: book }) {
  const who = new Map(careers(arcs).map((c) => [c.id, c.player.short]));
  return page('All-time records', html`<p class="muted">From every finalized round of every tournament.</p><ul class="matches">${allRecords(arcs, me ? book?.entries : null).map((r) => html`<li><div><strong>${r.title}</strong>
      ${r.holders.length ? r.holders.map((h) => html`<span>${and(h.ids.map((id) => who.get(id)))}${h.note ? `, ${h.note}` : ''}</span><br>`) : html`<span>Not set yet</span>`}</div><div class="right nowrap"><strong>${r.value ?? '—'}</strong></div></li>`)}</ul>
    ${me ? '' : html`<p class="muted small">Dinner bills are only shown to signed-in golfers.</p>`}<p><a class="more" href="#/players">Career statistics by player</a></p>`);
}

// ── More ────────────────────────────────────────────────────────────────────
export function more({ edition: e, me }) {
  const item = (href, t, d, out) => html`<li><a href="${href}" ${out ? html`target="_blank" rel="noopener"` : ''}><strong>${t}</strong><span>${d}</span></a></li>`;
  return page('More', html`<h2>${e.year}</h2><ul class="menu">${item('#/rules', 'Rules', 'Format, points and house rules')}${item('#/stats', 'Statistics', 'MVP, putting, birdies and best rounds')}${item('#/activity', 'Activity', 'Everything that has happened')}${item('#/scenarios', 'What it takes', 'Who can still win the Cup, and how')}
      ${item('#/games', 'Side games', 'Snake, skins and the daily challenges')}${item('#/photos', 'Photos', 'Photos and videos from the trip')}${item('#/ledger', 'Ledger', 'Shared costs, wagers and who owes whom')}
      ${e.guide ? item(e.guide, 'Trip guide', 'The official booklet (PDF)', true) : ''}</ul>
    <h2>All time</h2><ul class="menu">${item('#/players', 'Players', 'Profiles and career statistics')}${item('#/champions', 'Hall of Champions', 'Every winner, with a recap of each year')}${item('#/records', 'Records', 'The best and worst of every tournament')}</ul>
    ${me?.role === 'admin' ? html`<ul class="menu">${item('#/admin', 'Administrator', 'Edit the tournament')}</ul>` : ''}`);
}
