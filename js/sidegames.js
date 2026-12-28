// Side games. Separate from the Cup: nothing here touches points, differential or dinner.
//
// side: { [kind]: { [player]: { [hole]: value } } }, with these kinds:
//   putts:  putts taken from the putting surface (4 means four or more)
//   last:   1 for whoever finished this hole last, asked only when several golfers three-putted
//   bunker: played at least one shot from a greenside bunker on this hole
//   dist:   tee shot finished on the green, this many inches from the hole
export const GAMES = {
  snake: { name: 'Snake', hole: false, how: 'Three or more putts from the putting surface and the snake is yours. If two players do it on one hole, the last to finish takes it. Whoever holds it after 18 buys the first round of drinks. It resets every round. A conceded third putt counts as a three-putt. Putts from the fringe do not count.' },
  ctp: { name: 'Closest to the pin', hole: true, how: 'Tee shots finishing on the green only, measured before putting. Equal distances share the honors.' },
  sandies: { name: 'Sandies', hole: false, how: 'Gross par or better after playing at least one shot from a greenside bunker on that hole. Most sandies wins.' },
  skins: { name: 'Net skins', hole: false, how: 'Each hole is worth one skin. The lowest net score wins it, but only if nobody ties. If the low score is tied, that skin carries over and the next hole is worth one more. For example, if holes 1 and 2 are tied, hole 3 is worth three skins. Any skins still carrying over after 18 go unclaimed.' },
  greenie: { name: 'Greenie', hole: true, how: 'Closest tee shot on the green that is then turned into gross par or better. Equal distances share the honors.' },
  birdies: { name: 'Birdie pool', hole: false, how: 'Every gross birdie earns one share. An eagle is not a birdie here.' },
};

const best = (counts) => {
  const top = Math.max(0, ...Object.values(counts));
  return top ? Object.keys(counts).filter((id) => counts[id] === top) : [];
};

export function snake(round, side = {}) {
  const ids = round.teams.flat();
  const putts = Object.fromEntries(ids.map((id) => [id, Object.values(side.putts?.[id] ?? {}).reduce((a, b) => a + b, 0)]));
  const count = Object.fromEntries(ids.map((id) => [id, 0]));
  const takes = [];
  for (let hole = 1; hole <= 18; hole++) {
    const on = ids.filter((id) => side.putts?.[id]?.[hole] >= 3);
    if (!on.length) continue;
    on.forEach((id) => count[id]++);
    const last = on.length === 1 ? on : on.filter((id) => side.last?.[id]?.[hole]);
    // Until someone says who finished last, ask rather than guess.
    takes.push({ hole, player: last.length === 1 ? last[0] : null, on });
  }
  const end = takes.at(-1);
  return { putts, count, takes, holder: end?.player ?? null, unclear: end && !end.player ? end : null };
}

export function closest(round, res, side = {}, hole, needsPar = false) {
  const h = res.holes[hole - 1];
  const entries = round.teams.flat().filter((id) => side.dist?.[id]?.[hole] != null).map((id) => {
    const g = h.gross[id];
    return { id, inches: side.dist[id][hole], gross: g, ok: !needsPar || (g == null ? null : g <= h.par) };
  }).sort((a, b) => a.inches - b.inches);
  const low = entries.find((x) => x.ok)?.inches;
  return { entries, winners: entries.filter((x) => x.ok && x.inches === low).map((x) => x.id) };
}

export function sandies(round, res, side = {}) {
  const count = Object.fromEntries(round.teams.flat().map((id) => [id,
    res.holes.filter((h) => side.bunker?.[id]?.[h.hole] && h.gross[id] != null && h.gross[id] <= h.par).length]));
  return { count, winners: best(count) };
}

export function skins(round, res) {
  const count = Object.fromEntries(round.teams.flat().map((id) => [id, 0]));
  const won = [];
  let carry = 0;
  for (const h of res.holes.slice(0, res.through)) {
    const low = Math.min(...Object.values(h.net));
    const who = Object.keys(h.net).filter((id) => h.net[id] === low);
    if (who.length > 1) { carry++; continue; }
    count[who[0]] += carry + 1;
    won.push({ hole: h.hole, player: who[0], skins: carry + 1 });
    carry = 0;
  }
  return { count, won, carry, winners: best(count) };
}

export function birdies(round, res) {
  const count = Object.fromEntries(round.teams.flat().map((id) => [id, res.holes.filter((h) => h.gross[id] === h.par - 1).length]));
  return { count, total: Object.values(count).reduce((a, b) => a + b, 0) };
}

export const feet = (inches) => {
  const f = Math.floor(inches / 12), i = inches % 12;
  return [f ? `${f} ft` : '', i || !f ? `${i} in` : ''].filter(Boolean).join(' ');
};
