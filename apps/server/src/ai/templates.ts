import { type BallKind, type Bowled, finishLine, kindOf, lastName } from './lineCheck';

/**
 * What is said about a ball without the AI: 8 lines for every kind of ball. The page shows a word
 * like "Four!" in front of it. The words are plain, for people who are new to cricket, and they
 * fit what the 3D ground shows.
 */
export const TEMPLATES: Record<BallKind, string[]> = {
  dot: [
    '{{batter}} blocks it carefully.',
    '{{batter}} pushes it to a fielder nearby.',
    '{{bowler}} keeps it tight, and {{batter}} can only defend.',
    '{{batter}} hits it softly, and a fielder is there already.',
    'Good ball from {{bowler}}. {{batter}} just keeps it down.',
    '{{batter}} looks for a gap and finds a fielder.',
    '{{batter}} taps it and stays at home.',
    '{{bowler}} gives {{batter}} nothing to hit.',
  ],
  single: [
    '{{batter}} pushes it into a gap, and they change ends.',
    '{{batter}} taps it away and sets off quickly.',
    'An easy run for {{batter}}.',
    '{{batter}} plays it past a fielder and jogs to the other end.',
    'Good running. {{batter}} hardly had to hit it.',
    '{{bowler}} to {{batter}}, who finds a gap and runs.',
    '{{batter}} plays it softly, and they have time to run.',
    '{{batter}} waits for {{bowler}}, picks a gap and runs.',
  ],
  runs: [
    '{{batter}} hits it into a big gap, and they come back for more.',
    'They run hard. {{batter}} had seen the gap.',
    '{{batter}} beats the nearest fielder, and they run again.',
    'The fielder has a long way to go, and {{batter}} runs back.',
    'Quick feet from {{batter}}, and they turn for more.',
    '{{batter}} hits {{bowler}} hard, and the chase takes a while.',
    'Well run. {{batter}} called early, and nobody hesitated.',
    '{{batter}} finds so much room that they run again.',
  ],
  four: [
    '{{batter}} beats everybody, and the ball reaches the rope.',
    'What a shot from {{batter}}. No fielder gets near it.',
    '{{bowler}} gives {{batter}} some room, and it races to the boundary.',
    '{{batter}} hits it hard, and the fielder chases in vain.',
    'Great timing from {{batter}}, and nobody can stop it.',
    '{{batter}} finds the gap, and the ball does the rest.',
    '{{bowler}} can only watch as {{batter}} finds the boundary.',
    'That is hit with power. {{batter}} does not even have to run.',
  ],
  six: [
    '{{batter}} hits it high, and it lands in the crowd.',
    'Huge hit from {{batter}}. It flies over the rope.',
    '{{batter}} swings hard at {{bowler}}, and the crowd has the ball.',
    'Up it goes, and {{batter}} knows it is big enough.',
    'A giant hit from {{batter}}, far over the rope.',
    '{{bowler}} makes a mistake, and {{batter}} sends it into the stands.',
    'No fielder can help {{bowler}} here. {{batter}} clears them all.',
    '{{batter}} hits it so high that the fielders just look up.',
  ],
  wide: [
    'Too far away for {{batter}} to reach. An extra run and an extra ball.',
    '{{bowler}} misses the mark, and {{batter}} lets it go.',
    '{{batter}} leaves it alone, and the team gets an extra run.',
    'A gift from {{bowler}}. {{batter}} did not have to move.',
    '{{bowler}} loses control, and {{batter}} cannot reach it.',
    'That was never close to {{batter}}. An extra run and an extra ball.',
    '{{batter}} watches it go by. {{bowler}} has to try again.',
    'The ball gets away from {{bowler}}, and {{batter}} stays still.',
  ],
  noball: [
    '{{bowler}} stepped too far. The next ball is a free hit for {{batter}}.',
    'A foot over the line from {{bowler}}, and a free hit for {{batter}}.',
    '{{bowler}} oversteps. {{batter}} can swing freely at the next ball.',
    '{{bowler}} steps over the line, and {{batter}} gets a free hit.',
    'Too far forward from {{bowler}}. A free hit comes next for {{batter}}.',
    '{{batter}} misses it, but {{bowler}} was over the line. Free hit next.',
    '{{bowler}} has overstepped, and {{batter}} will like the next ball.',
    'A costly step from {{bowler}}. A free hit is next for {{batter}}.',
  ],
  bye: [
    '{{batter}} misses it, and so does the keeper. They run.',
    'Nobody touches it, and {{batter}} runs anyway.',
    'It goes past {{batter}} and past the keeper, and they run.',
    '{{batter}} does not touch it, but there is time to run.',
    'The keeper cannot stop it, and {{batter}} sets off.',
    '{{bowler}} beats {{batter}}, but the ball gets away and they run.',
    'No bat on it from {{batter}}, and they run all the same.',
    '{{batter}} swings and misses, and they sneak a run.',
  ],
  legbye: [
    'It hits {{batter}} on the leg and rolls away, so they run.',
    '{{batter}} misses, it comes off the leg, and they run.',
    'It comes off the body of {{batter}}, and there is time to run.',
    'The ball bounces off {{batter}}, and they run.',
    '{{bowler}} hits {{batter}} on the leg, and the ball runs away.',
    'No bat on it, only the leg of {{batter}}. They still run.',
    '{{batter}} gets a leg in the way, and they take the run.',
    'The ball thuds into {{batter}}, and they run all the same.',
  ],
  bowled: [
    '{{bowler}} hits the stumps, and {{batter}} has to go.',
    '{{batter}} misses it, and the stumps fly.',
    'The stumps are down. {{bowler}} is too good for {{batter}}.',
    '{{batter}} swings, misses, and hears the stumps fall.',
    '{{batter}} is bowled by {{bowler}}.',
    '{{bowler}} finds a way past {{batter}} and hits the stumps.',
    'No answer from {{batter}}. {{bowler}} knocks the stumps over.',
    'What a ball from {{bowler}}. {{batter}} looks back at broken stumps.',
  ],
  // Without the bowler, who may be the one who takes the catch.
  caught: [
    '{{batter}} hits it high, and {{fielder}} takes the catch.',
    '{{fielder}} runs, waits and holds the catch. {{batter}} has to go.',
    'Up in the air, and {{fielder}} is under it. {{batter}} is caught.',
    '{{batter}} goes for the big hit and finds {{fielder}}.',
    '{{fielder}} makes no mistake, and {{batter}} is caught.',
    'Not far enough from {{batter}}. {{fielder}} catches it.',
    '{{fielder}} has safe hands, and {{batter}} has to walk back.',
    '{{batter}} is caught by {{fielder}}.',
  ],
  lbw: [
    'It hits {{batter}} on the leg, in front of the stumps.',
    '{{batter}} misses, and the leg was in front of the stumps.',
    '{{bowler}} hits the leg of {{batter}}. It was going to hit the stumps.',
    '{{batter}} is leg before wicket to {{bowler}}.',
    'The leg of {{batter}} stops a ball that would have hit the stumps.',
    'No bat, only leg. {{batter}} was in front of the stumps.',
    '{{bowler}} traps {{batter}} in front of the stumps.',
    '{{batter}} is too late, and the ball hits the leg. Leg before wicket.',
  ],
  stumped: [
    '{{batter}} steps forward and misses. {{fielder}} does the rest.',
    '{{fielder}} is quick behind the stumps. {{batter}} was too far forward.',
    '{{batter}} leaves the line, and {{fielder}} breaks the stumps.',
    '{{batter}} is stumped by {{fielder}}, off {{bowler}}.',
    '{{bowler}} tempts {{batter}} forward, and {{fielder}} is waiting.',
    '{{batter}} misses and cannot get back. {{fielder}} is too fast.',
    'Great hands from {{fielder}}, and {{batter}} is stumped.',
    '{{batter}} goes for a walk, and {{fielder}} takes the bails off.',
  ],
  // {{batter}} is the one who is out, who may not be the one who hit the ball.
  runout: [
    '{{batter}} is run out by {{fielder}}.',
    '{{fielder}} throws, the stumps break, and {{batter}} is short.',
    '{{batter}} does not get there in time. What a throw from {{fielder}}.',
    'They should not have run. {{fielder}} is too quick for {{batter}}.',
    'A quick throw from {{fielder}}, and {{batter}} is run out.',
    '{{batter}} runs, {{fielder}} throws, and the throw is faster.',
    'No chance for {{batter}}. {{fielder}} hits the stumps from far away.',
    'A risky run, and {{batter}} pays for it. {{fielder}} is too sharp.',
  ],
};

/**
 * Taken in turns, so balls that follow each other never sound the same. It never fails, because
 * the ball is stored in the same step: an error here would stop the match.
 */
export function templateFor(seq: number, ball: Bowled): string {
  const templates = TEMPLATES[kindOf(ball)];
  for (let i = 0; i < templates.length; i++) {
    const line = finishLine(templates[(seq + i) % templates.length]!, ball);
    if (line.ok) return line.text;
  }
  return `${lastName(ball.bowler)} to ${lastName(ball.batter)}.`; // a catch without a fielder
}
