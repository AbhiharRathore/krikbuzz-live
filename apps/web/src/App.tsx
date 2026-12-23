import { type ReactNode, useState } from 'react';
import { Ground } from './ground/Ground';
import { Notice } from './parts/Notice';
import { Scoreboard } from './parts/Scoreboard';
import { type Tab, Tabs } from './parts/Tabs';
import { Login } from './sheets/Login';
import { Chat } from './tabs/Chat';
import { Match } from './tabs/Match';
import { Ranking } from './tabs/Ranking';
import { Scorecard } from './tabs/Scorecard';

const CONTENT: Record<Tab, ReactNode> = {
  match: <Match />,
  scorecard: <Scorecard />,
  chat: <Chat />,
  ask: <p>Soon you can ask anything about this match here.</p>,
  ranking: <Ranking />,
};

/** The ground with the scoreboard on it, and the panel. Styles.css puts them side by side. */
export function App() {
  const [tab, setTab] = useState<Tab>('match');
  return (
    <div className={`app on-${tab}`}>
      <header className="stage">
        <Ground />
        <Scoreboard />
        <Notice />
      </header>
      <main className="panel">
        <Tabs selected={tab} onSelect={setTab} />
        <div className="content" key={tab}>
          {CONTENT[tab]}
        </div>
      </main>
      <Login />
    </div>
  );
}
