const india = [
  "Rohit Sharma",
  "Shubman Gill",
  "Virat Kohli",
  "Suryakumar Yadav",
  "Rishabh Pant",
  "Hardik Pandya",
  "Ravindra Jadeja",
  "Axar Patel",
  "Jasprit Bumrah",
  "Mohammed Siraj",
  "Arshdeep Singh",
];
const australia = [
  "Travis Head",
  "David Warner",
  "Mitchell Marsh",
  "Glenn Maxwell",
  "Marcus Stoinis",
  "Tim David",
  "Matthew Wade",
  "Pat Cummins",
  "Mitchell Starc",
  "Adam Zampa",
  "Josh Hazlewood",
];
export const buckets = ["0-5", "6-10", "11+"];
export function points(choice, runs) {
  return [10, 3, 0][
    Math.abs(buckets.indexOf(choice) - (runs <= 5 ? 0 : runs <= 10 ? 1 : 2))
  ];
}
const fresh = (innings, target = 0) => ({
  innings,
  target,
  team: target ? "India" : "Australia",
  runs: 0,
  wickets: 0,
  legal: 0,
  extras: 0,
  strike: 0,
  partner: 1,
  bat: {},
  bowl: {},
  recent: [],
  overRuns: 0,
  partnership: 0,
  pBalls: 0,
});
export function play(prev, seq, outcome) {
  const s = !prev
    ? fresh(1)
    : prev.done
      ? fresh(prev.innings + 1, prev.target ? 0 : prev.runs + 1)
      : structuredClone(prev);
  const [bat, bowl] = s.target ? [india, australia] : [australia, india];
  const over = Math.floor(s.legal / 6) + 1,
    ball = (s.legal % 6) + 1;
  if (!s.recent.length || s.recent[0].over !== over) {
    s.recent = [];
    s.overRuns = 0;
  }
  const batter = bat[s.strike],
    bowler = bowl[[8, 10, 7, 9, 4][(over - 1) % 5]];
  for (const i of [s.strike, s.partner])
    s.bat[bat[i]] ??= { runs: 0, balls: 0, fours: 0, sixes: 0 };
  const b = s.bat[batter],
    p = (s.bowl[bowler] ??= { balls: 0, runs: 0, wickets: 0, maidens: 0 });
  const face =
    outcome ??
    [
      "0",
      "0",
      "0",
      "0",
      "0",
      "1",
      "1",
      "1",
      "1",
      "1",
      "1",
      "2",
      "2",
      "4",
      "4",
      "4",
      "6",
      "W",
      "Wd",
      "0",
      "1",
      "1",
      "0",
      "0",
      "1",
      "2",
      "4",
      "0",
      "1",
      "Nb",
      "0",
      "1",
      "W",
      "0",
      "1",
      "1",
    ][Math.floor(Math.random() * 36)];
  const legal = !["Wd", "Nb"].includes(face),
    wicket = face === "W" && !s.free;
  const runs = Number(face) || 0,
    extras = +!legal;
  if (legal) {
    s.legal++;
    b.balls++;
    p.balls++;
    s.pBalls++;
  }
  if (face !== "Wd") s.free = face === "Nb";
  b.runs += runs;
  b.fours += +(runs === 4);
  b.sixes += +(runs === 6);
  s.extras += extras;
  s.runs += runs + extras;
  p.runs += runs + extras;
  s.overRuns += runs + extras;
  s.partnership += runs + extras;
  if (wicket) {
    b.out = bowler;
    s.wickets++;
    p.wickets++;
    s.strike = s.wickets + 1;
    s.partnership = s.pBalls = 0;
  }
  const endOver = legal && ball === 6;
  if (endOver && !s.overRuns) p.maidens++;
  if (Boolean(runs % 2) !== endOver)
    [s.strike, s.partner] = [s.partner, s.strike];
  s.done =
    s.wickets === 10 ||
    s.legal === 120 ||
    Boolean(s.target && s.runs >= s.target);
  s.overs = Math.floor(s.legal / 6) + "." + (s.legal % 6);
  s.rate = s.legal ? ((s.runs * 6) / s.legal).toFixed(2) : "0.00";
  if (!s.done)
    s.bat[bat[s.wickets + 1]] ??= { runs: 0, balls: 0, fours: 0, sixes: 0 };
  s.striker = bat[s.strike];
  s.nonStriker = bat[s.partner];
  s.bowler = bowler;
  const result = wicket ? "W" : extras ? face : String(runs);
  s.recent.push({ over, result });
  const action = wicket
    ? "OUT! Bowled by " + bowler + "."
    : extras
      ? face === "Wd"
        ? "Wide, one extra."
        : "No-ball, one extra. Free hit next."
      : {
          0: "No run.",
          1: "A single to rotate the strike.",
          2: "Two runs.",
          4: "FOUR! A boundary for " + batter + ".",
          6: "SIX! " + batter + " clears the rope.",
        }[runs];
  return {
    type: "ball",
    matchId: "demo",
    seq,
    innings: s.innings,
    over,
    ball,
    batter,
    bowler,
    runs,
    extras,
    wicket,
    legal,
    endOver,
    result,
    timestamp: Date.now(),
    commentary: action,
    score: s,
  };
}
