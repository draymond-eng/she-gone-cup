import { GAMES } from './sidegames.js';

// Checks an edition before it is saved. Returns a list of plain-English problems.
// The database repeats the checks that protect scoring.
const isStr = (v, max = 300) => typeof v === 'string' && v.length <= max;
const isNum = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const DATE = /^(\d{4}-\d{2}-\d{2})?$/;
const ID = /^[a-z0-9-]{1,40}$/;
const FILE = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;
const isAsset = (v) => v == null || (isStr(v) && FILE.test(v));

const isZone = (z) => { try { return isStr(z) && Boolean(z) && Boolean(new Intl.DateTimeFormat('en-US', { timeZone: z })); } catch { return false; } };

export function validateEdition(e) {
  const bad = [];
  const need = (ok, msg) => { if (!ok) bad.push(msg); };
  if (!e || typeof e !== 'object') return ['No tournament data was sent.'];

  need(isInt(e.year, 2000, 2200), 'Year must be a four-digit year.');
  for (const k of ['name', 'club', 'ordinal', 'tagline', 'location', 'address', 'tees', 'guide', 'ratingsNote']) need(isStr(e[k]), `${k} is missing or too long.`);
  need(isStr(e.startDate) && DATE.test(e.startDate) && isStr(e.endDate) && DATE.test(e.endDate), 'Tournament dates are not valid.');
  need(isNum(e.allowance, 0, 100), 'Handicap allowance must be 0 to 100.');
  need(['difference', 'whs'].includes(e.strokeMethod), 'Unknown stroke rounding method.');
  need(isZone(e.timeZone), 'The time zone must look like America/New_York.');
  need(e.points && ['win', 'tie', 'loss'].every((k) => isNum(e.points[k], 0, 100)), 'Points must be numbers of 0 or more.');
  need(Array.isArray(e.tiebreakers) && new Set(e.tiebreakers).size === e.tiebreakers.length
    && e.tiebreakers.every((t) => ['differential', 'net', 'putting'].includes(t)), 'Tiebreakers are not valid.');
  need(/^(https:\/\/|assets\/|$)/.test(e.guide ?? 'x'), 'The trip guide must be an https link or a file in assets/.');
  need(isStr(e.houseRules, 5000), 'The house rules are missing or too long.');
  need(isStr(e.recap, 8000), 'The recap is missing or too long.');
  need([e.heroPhoto, e.groupPhoto, e.championPhoto, e.logo].every(isAsset), 'An uploaded file reference is not valid.');
  need(Array.isArray(e.notes) && e.notes.length <= 60
    && e.notes.every((n) => n && isStr(n.date) && DATE.test(n.date) && isStr(n.title) && isStr(n.detail, 3000)), 'Itinerary notes are not valid.');

  if (!Array.isArray(e.players) || e.players.length < 2 || e.players.length > 24) return [...bad, 'There must be 2 to 24 players.'];
  const ids = e.players.map((p) => p?.id);
  need(ids.every((id) => isStr(id) && ID.test(id)) && new Set(ids).size === ids.length, 'Each player needs a unique id.');
  for (const p of e.players) {
    need(isStr(p?.name, 80) && p.name.trim() && isStr(p?.short, 20) && p.short.trim(), 'Every player needs a full name and a short name.');
    need(isNum(p?.index, -10, 54), `${p?.short || 'A player'}: Handicap Index must be between -10 and 54.`);
  }
  need(Array.isArray(e.puttingOrder) && new Set(e.puttingOrder).size === e.puttingOrder.length
    && e.puttingOrder.every((id) => ids.includes(id)), 'Putting contest order is not valid.');
  need(e.championId == null || ids.includes(e.championId), 'The champion must be one of the players.');

  if (!Array.isArray(e.rounds) || !e.rounds.length || e.rounds.length > 12) return [...bad, 'There must be 1 to 12 rounds.'];
  const rids = e.rounds.map((r) => r?.id);
  need(rids.every((id) => isStr(id) && ID.test(id)) && new Set(rids).size === rids.length, 'Each round needs a unique id.');
  for (const r of e.rounds) {
    const at = isStr(r?.name, 60) && r.name.trim() ? r.name : 'A round';
    need(at !== 'A round', 'Every round needs a name.');
    need(isStr(r?.date) && DATE.test(r.date), `${at}: the date is not valid.`);
    need(isStr(r?.time) && /^(([01]\d|2[0-3]):[0-5]\d)?$/.test(r.time), `${at}: the tee time is not valid.`);
    const teams = Array.isArray(r?.teams) && r.teams.length === 2 && r.teams.every((t) => Array.isArray(t) && t.length === 2) ? r.teams.flat() : null;
    need(teams && new Set(teams).size === 4 && teams.every((id) => ids.includes(id)), `${at}: pairings need four different players, two a side.`);
    need(teams?.every((id) => isInt(r.strokes?.[id], 0, 54)), `${at}: match strokes must be whole numbers from 0 to 54.`);
    const c = r?.course;
    if (!c) { bad.push(`${at}: course details are missing.`); continue; }
    need(isStr(c.name, 80) && c.name.trim() && isStr(c.short, 30) && c.short.trim() && isStr(c.designer) && isStr(c.note, 600) && isStr(c.cardUrl) && /^(https:\/\/.*)?$/.test(c.cardUrl), `${at}: the course needs a name and a short name, and its scorecard link must start with https.`);
    need(isNum(c.rating, 50, 90) && isInt(c.slope, 55, 155) && isInt(c.par, 54, 80), `${at}: check the course par, rating and slope (55 to 155).`);
    need(Array.isArray(c.si) && c.si.length === 18 && new Set(c.si).size === 18 && c.si.every((n) => isInt(n, 1, 18)), `${at}: stroke indices must use each number from 1 to 18 exactly once.`);
    const pars = Array.isArray(c.pars) && c.pars.length === 18 && c.pars.every((n) => isInt(n, 3, 6));
    need(pars, `${at}: every hole needs a par from 3 to 6.`);
    if (pars) {
      const total = c.pars.reduce((a, b) => a + b, 0);
      need(total === c.par, `${at}: the hole pars add up to ${total}, but the course par is ${c.par}.`);
    }
    need(Array.isArray(r.games) && r.games.every((g) => GAMES[g?.id] && isStr(g.prize, 120) && (g.stake == null || isInt(g.stake, 1, 1000000)) && (GAMES[g.id].hole ? isInt(g.hole, 1, 18) : g.hole == null)), `${at}: choose a hole from 1 to 18 for each closest-to-the-pin or greenie game, and dollar stakes up to $10,000.`);
    need(isAsset(r.photo), `${at}: the photo reference is not valid.`);
    bad.push(...validateExtras(r).map((m) => `${at}: ${m}`));
  }
  return bad;
}

function validateExtras({ puttingWinner, dinner }) {
  const bad = [];
  if (![null, 0, 1].includes(puttingWinner)) bad.push('the putting contest winner is not valid.');
  if (!dinner || !isStr(dinner.venue, 120) || typeof dinner.paid !== 'boolean') bad.push('dinner details are not valid.');
  return bad;
}
