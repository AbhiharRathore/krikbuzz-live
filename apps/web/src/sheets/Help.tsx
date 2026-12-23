import { Sheet } from './Sheet';

const CRICKET = [
  [
    'Two teams',
    'One team bats and tries to score runs. The other bowls and tries to stop them. Then they swap.',
  ],
  [
    'Runs',
    'Running between the wickets scores 1, 2 or 3. Reaching the rope scores 4. Clearing it in the air scores 6.',
  ],
  ['Out', 'A batter who is out has to leave. After 10 are out, the team is finished.'],
  ['Overs', '6 balls make one over. Each team gets 20 overs.'],
  ['Reading 132/4', '132 runs scored, 4 batters out.'],
  ['Winning', 'The second team must score more than the first team did.'],
];

export function Help({ isOpen, onClose }: { isOpen: boolean; onClose(): void }) {
  return (
    <Sheet title="Cricket in 30 seconds" isOpen={isOpen} onClose={onClose}>
      <dl>
        {CRICKET.map(([name, meaning]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{meaning}</dd>
          </div>
        ))}
      </dl>
    </Sheet>
  );
}
