// The inaugural edition. `npm run stamp` copies it into supabase/schema.sql, which inserts it
// once and never overwrites it. The website also shows it until a database is connected.
const NOTE = 'https://www.streamsongresort.com/content/uploads';
const round = (id, name, date, time, teams, course, strokes, games) => ({
  id, name, date, time, teams, strokes, course, games,
  final: false, puttingWinner: null, photo: null, dinner: { venue: '', paid: false, drinks: false },
});
const game = (id, hole = null, prize = '', stake = null) => ({ id, hole, prize, stake }); // stake in cents
const SNAKE = game('snake', null, 'Buys the first round of drinks for the group');

export const seedEdition = {
  id: '2027', year: 2027, name: '“She Gone” Cup', club: 'She Gone Golf Club',
  ordinal: 'Inaugural Championship', tagline: 'Four golfers. Three rounds. One champion.',
  location: 'Streamsong Resort, Bowling Green, Florida', address: '1000 Streamsong Drive, Bowling Green, FL 33834',
  startDate: '2027-01-15', endDate: '2027-01-18', timeZone: 'America/New_York',
  tees: 'Black/Silver', allowance: 100, strokeMethod: 'difference',
  points: { win: 1, tie: 0.5, loss: 0 },
  tiebreakers: ['differential', 'net', 'putting'], puttingOrder: [],
  championId: null, heroPhoto: null, groupPhoto: null, championPhoto: null, logo: null, recap: '', guide: 'assets/She_Gone_Cup_2027.pdf',
  ratingsNote: 'Ratings from the Florida State Golf Association, checked December 26, 2026. Some resort scorecards differ, so reconfirm in GHIN before Round I.',
  houseRules: [ // one rule a line; the part before the colon is shown in bold
    'Breakfast ball: One optional breakfast ball off the first tee each day. If taken, the second ball must be played.',
    'Gimmes: Within one standard putter length.',
    'Lateral drops: All lost balls, out-of-bounds balls and balls in penalty areas receive lateral relief under our custom one-stroke penalty rule. Drop within two club lengths of the estimated entry point or loss location, no closer to the hole.',
    'Mulligans: None after the opening tee shot.',
    'Preferred lies: None. Play it as it lies.',
    'Bunkers: No improving your lie.',
    'Handicaps: Locked before the tournament. Everyone plays off Marcus.',
    'Tees: Black/Silver every round.',
    'Snake: Conceded third putts count toward Snake.',
    'Scorekeeping: Record individual gross scores, including gimmes and penalties.',
    'Match play: All 18 holes count toward championship hole differential.',
    'Disputes: Resolve before teeing off on the next hole.',
  ].join('\n'),
  notes: [
    { date: '2027-01-15', title: 'Arrival day', detail: 'Travel and check-in details to be confirmed.' },
    { date: '2027-01-18', title: 'Champion crowned', detail: 'The champion is confirmed after the final round. Departure details to be confirmed.' },
  ],
  players: [
    { id: 'marcus', name: 'Marcus Clifford', short: 'Marcus', index: 6.1 },
    { id: 'sean', name: 'Sean McCarthy', short: 'Sean', index: 10.0 },
    { id: 'dray', name: 'Draymond Washington', short: 'Dray', index: 15.8 },
    { id: 'julio', name: 'Julio Arjona', short: 'Julio', index: 23.1 },
  ],
  rounds: [
    round('r1', 'Round I', '2027-01-16', '10:10', [['dray', 'julio'], ['marcus', 'sean']], {
      name: 'Streamsong Red', short: 'Red', designer: 'Bill Coore & Ben Crenshaw',
      note: 'A strategic course among large dunes. The 16th is a Biarritz par 3 with a deep swale through the green.',
      cardUrl: `${NOTE}/2026/02/Red-2021-Scorecard.pdf`, par: 72, rating: 70.4, slope: 130,
      pars: [4, 5, 4, 4, 4, 3, 5, 3, 4, 4, 4, 4, 5, 3, 4, 3, 4, 5],
      si: [4, 2, 14, 16, 6, 18, 12, 10, 8, 9, 5, 3, 15, 11, 1, 7, 13, 17],
    }, { marcus: 0, sean: 4, dray: 11, julio: 20 }, [SNAKE, game('ctp', 16, '', 1000), game('sandies')]),
    round('r2', 'Round II', '2027-01-17', '09:48', [['dray', 'sean'], ['marcus', 'julio']], {
      name: 'Bone Valley', short: 'Bone Valley', designer: 'David McLay Kidd',
      note: 'New course with natural ridges and bowls. Preview play, ahead of the January 26 grand opening. Walking only.',
      cardUrl: `${NOTE}/2026/10/Bone-Valley-Scorecard-2026.pdf`, par: 72, rating: 70.6, slope: 125,
      pars: [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5],
      si: [5, 7, 13, 9, 1, 17, 15, 3, 11, 6, 12, 18, 2, 14, 16, 10, 4, 8],
    }, { marcus: 0, sean: 4, dray: 11, julio: 19 }, [SNAKE, game('skins', null, '', 200), game('greenie', 12)]),
    round('r3', 'Final Round', '2027-01-18', '07:53', [['dray', 'marcus'], ['sean', 'julio']], {
      name: 'Streamsong Black', short: 'Black', designer: 'Gil Hanse & Jim Wagner',
      note: 'Large-scale contours and imaginative greens. The par-4 ninth plays to a punchbowl green beyond the windmill.',
      cardUrl: `${NOTE}/2026/02/Black-2021-Scorecard.pdf`, par: 73, rating: 71.1, slope: 127,
      pars: [5, 4, 4, 5, 3, 4, 3, 4, 4, 5, 4, 5, 4, 4, 3, 4, 3, 5],
      si: [12, 16, 4, 2, 6, 18, 14, 8, 10, 11, 3, 7, 9, 15, 17, 1, 13, 5],
    }, { marcus: 0, sean: 4, dray: 11, julio: 19 }, [SNAKE, game('ctp', 17, '', 1000), game('birdies')]),
  ],
};
