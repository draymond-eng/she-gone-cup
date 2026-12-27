// The scoring engine. Everything here is worked out from gross scores; no result is ever stored.

export const HOLES = 18;

export function strokesOnHole(playingHandicap, strokeIndex) {
  return Math.floor(playingHandicap / 18) + (strokeIndex <= playingHandicap % 18 ? 1 : 0);
}

export function netScore(grossScore, playingHandicap, strokeIndex) {
  return grossScore - strokesOnHole(playingHandicap, strokeIndex);
}

/** Unrounded course handicap from a Handicap Index. */
export function courseHandicap(index, { rating, slope, par }) {
  return index * (slope / 113) + (rating - par);
}

/**
 * Match strokes for every player, relative to the lowest course handicap.
 * 'difference': subtract first, round once (how the 2027 table was worked out).
 * 'whs':        round each playing handicap, then subtract (Rules of Handicapping).
 */
export function matchStrokes(players, course, allowance = 100, method = 'difference') {
  const raw = players.map((p) => (courseHandicap(p.index, course) * allowance) / 100);
  const playing = method === 'whs' ? raw.map(Math.round) : raw;
  const low = Math.min(...playing);
  return Object.fromEntries(players.map((p, i) => [p.id, Math.round(playing[i] - low)]));
}

const other = (side) => 1 - side;

/** scores: { [playerId]: { [hole]: gross } } */
export function computeRound(round, scores = {}) {
  const ids = round.teams.flat();
  const holes = [];
  let lead = 0; // from team 0's side
  let played = 0;
  let through = 0;
  let prefix = true; // every hole so far has been completed
  let official = null;

  for (let hole = 1; hole <= HOLES; hole++) {
    const par = round.course.pars[hole - 1];
    const si = round.course.si[hole - 1];
    const gross = {}, net = {}, strokes = {};
    for (const id of ids) {
      strokes[id] = strokesOnHole(round.strokes[id] ?? 0, si);
      gross[id] = scores[id]?.[hole] ?? null;
      net[id] = gross[id] == null ? null : gross[id] - strokes[id];
    }
    const complete = ids.length > 0 && ids.every((id) => gross[id] != null);
    const best = round.teams.map((team) => {
      const nets = team.map((id) => net[id]).filter((n) => n != null);
      return nets.length ? Math.min(...nets) : null;
    });
    // A hole is only awarded once all four scores are in.
    let winner = null; // 0 | 1 | 'half' | null
    if (complete) {
      winner = best[0] === best[1] ? 'half' : best[0] < best[1] ? 0 : 1;
      played++;
    } else {
      prefix = false;
    }
    // The match only advances through holes completed in order from the 1st.
    if (prefix) {
      through = hole;
      if (winner === 0) lead++;
      if (winner === 1) lead--;
    }
    // The official result freezes at the hole where the lead exceeds the holes left.
    // Play continues, and those later holes still move the 18-hole differential.
    const left = HOLES - hole;
    if (prefix && !official) {
      if (Math.abs(lead) > left) {
        const margin = Math.abs(lead);
        official = {
          winner: lead > 0 ? 0 : 1, hole, margin, left,
          text: left > 0 ? `${margin} & ${left}` : `${margin} UP`,
        };
      } else if (left === 0) {
        official = { winner: 'half', hole, margin: 0, left: 0, text: 'AS' };
      }
    }
    holes.push({ hole, par, si, gross, net, strokes, best, winner, complete, lead: prefix ? lead : null });
  }

  const sum = (from, to, pick) => {
    const vals = holes.slice(from, to).map(pick).filter((v) => v != null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
  };
  const players = {};
  for (const id of ids) {
    const g = (h) => h.gross[id], n = (h) => h.net[id];
    players[id] = {
      out: sum(0, 9, g), in: sum(9, 18, g), gross: sum(0, 18, g),
      netOut: sum(0, 9, n), netIn: sum(9, 18, n), net: sum(0, 18, n),
    };
  }

  const last = holes.findLastIndex((h) => Object.values(h.gross).some((g) => g != null)) + 1;
  const missing = holes.filter((h) => !h.complete && h.hole < last).map((h) => h.hole);
  const complete = played === HOLES;

  let dinner = { state: 'pending', team: null };
  if (official?.winner === 'half') {
    dinner = round.puttingWinner == null
      ? { state: 'putting', team: null }
      : { state: 'owed', team: other(round.puttingWinner) };
  } else if (official) {
    dinner = { state: 'owed', team: other(official.winner) };
  }

  return {
    holes, players, played, through, remaining: HOLES - through, lead, differential: lead,
    leader: lead === 0 ? null : lead > 0 ? 0 : 1,
    started: last > 0, complete, official, missing, dinner,
  };
}

/**
 * scores: { [roundId]: { [playerId]: { [hole]: gross } } }
 * The official table counts finalized rounds only. With { provisional: true } it also counts
 * rounds still being played, as they stand now.
 */
export function computeStandings(edition, scores = {}, { provisional = false } = {}) {
  const results = edition.rounds.map((r) => computeRound(r, scores[r.id]));
  const rows = edition.players.map((player) => {
    const row = {
      player, points: 0, differential: 0, net: 0, gross: 0, holesPlayed: 0,
      finals: 0, won: 0, lost: 0, tied: 0, holesWon: 0, birdies: 0, pars: 0, rounds: {},
    };
    edition.rounds.forEach((round, i) => {
      const side = round.teams.findIndex((t) => t.includes(player.id));
      if (side < 0) return;
      const res = results[i];
      row.rounds[round.id] = { points: null, differential: 0, started: res.started };
      if (!(provisional || round.final)) return;
      if (round.final) row.finals++;
      const sign = side === 0 ? 1 : -1;
      let points = null;
      if (res.official) {
        const w = res.official.winner;
        if (w === 'half') { points = edition.points.tie; row.tied++; }
        else if (w === side) { points = edition.points.win; row.won++; }
        else { points = edition.points.loss; row.lost++; }
        row.points += points;
      }
      const differential = res.differential * sign || 0;
      row.differential += differential;
      row.rounds[round.id] = { points, differential, started: res.started };
      for (const h of res.holes) {
        const g = h.gross[player.id];
        if (g != null) {
          if (g === h.par - 1) row.birdies++;
          if (g === h.par) row.pars++;
        }
        if (h.complete) {
          row.net += h.net[player.id];
          row.gross += g;
          row.holesPlayed++;
          if (h.winner === side) row.holesWon++;
        }
      }
    });
    return row;
  });

  const putt = (id) => {
    const i = (edition.puttingOrder ?? []).indexOf(id);
    return i < 0 ? Infinity : i;
  };
  const breakers = {
    differential: (a, b) => b.differential - a.differential,
    // Totals only compare fairly over the same number of holes.
    net: (a, b) => (a.holesPlayed === b.holesPlayed ? a.net - b.net : 0),
    putting: (a, b) => {
      const x = putt(a.player.id), y = putt(b.player.id);
      return x === y ? 0 : x - y;
    },
  };
  const compare = (a, b) => {
    if (a.points !== b.points) return b.points - a.points;
    for (const key of edition.tiebreakers) {
      const d = breakers[key]?.(a, b) ?? 0;
      if (d) return d;
    }
    return 0;
  };
  rows.sort(compare);
  rows.forEach((row, i) => {
    row.rank = i > 0 && compare(rows[i - 1], row) === 0 ? rows[i - 1].rank : i + 1;
  });
  rows.forEach((row) => { row.tiedRank = rows.filter((r) => r.rank === row.rank).length > 1; });

  return {
    rows, results,
    started: results.some((r) => r.started),
    counted: edition.rounds.some((r, i) => (provisional ? results[i].started : r.final)),
    complete: edition.rounds.every((r) => r.final),
  };
}

/** Names of the players on a side, e.g. "Dray & Julio". */
export function teamName(edition, round, side) {
  return round.teams[side].map((id) => edition.players.find((p) => p.id === id)?.short ?? '?').join(' & ');
}

/** The round to open by default: the first that is not finalized, else the last. */
export function activeRound(edition) {
  return edition.rounds.find((r) => !r.final) ?? edition.rounds.at(-1);
}
