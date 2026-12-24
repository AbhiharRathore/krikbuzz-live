import { type ReactNode, useState } from 'react';
import { Ground } from './ground/Ground';
import { Notice } from './parts/Notice';
import { Scoreboard } from './parts/Scoreboard';
import { Spoken } from './parts/Spoken';
import { type Tab, Tabs } from './parts/Tabs';
import { Help } from './sheets/Help';
import { Login } from './sheets/Login';
import { Ask } from './tabs/Ask';
import { Chat } from './tabs/Chat';
import { Match } from './tabs/Match';
import { Ranking } from './tabs/Ranking';
import { Scorecard } from './tabs/Scorecard';

const CONTENT: Record<Tab, ReactNode> = {
  match: <Match />,
  scorecard: <Scorecard />,
  chat: <Chat />,
  ask: <Ask />,
  ranking: <Ranking />,
};

/** The ground with the scoreboard on it, and the panel. Styles.css puts them side by side. */
export function App() {
  const [tab, setTab] = useState<Tab>('match');
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  return (
    <div className={`app on-${tab}`}>
      <header className="stage">
        <Ground />
        <Scoreboard onHelp={() => setIsHelpOpen(true)} />
        <Notice />
        <Spoken />
      </header>
      <main className="panel">
        <Tabs selected={tab} onSelect={setTab} />
        <div className="content" key={tab}>
          {CONTENT[tab]}
        </div>
      </main>
      <Login />
      <Help isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} />
    </div>
  );
}
