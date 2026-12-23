export type Tab = 'match' | 'scorecard' | 'chat' | 'ask' | 'ranking';

// The pictures are from Lucide (lucide.dev, ISC licence).
const TABS: { id: Tab; name: string; picture: string }[] = [
  {
    id: 'match',
    name: 'Match',
    picture:
      'M16.247 7.761a6 6 0 0 1 0 8.478M19.075 4.933a10 10 0 0 1 0 14.134M4.925 19.067a10 10 0 0 1 0-14.134M7.753 16.239a6 6 0 0 1 0-8.478M10 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  },
  {
    id: 'scorecard',
    name: 'Scorecard',
    picture:
      'M11 5h10M11 12h10M11 19h10M4 4h1v5M4 9h2M6.5 20H3.4c0-1 2.6-1.925 2.6-3.5a1.5 1.5 0 0 0-2.6-1.02',
  },
  {
    id: 'chat',
    name: 'Chat',
    picture:
      'M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719',
  },
  {
    id: 'ask',
    name: 'Ask',
    picture:
      'M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0M9 9.5a3 2.5 0 0 1 6 0c0 2-2 2-3 3.5M12 17h.01',
  },
  {
    id: 'ranking',
    name: 'Ranking',
    picture:
      'M10 14.66V17a1 1 0 0 1-1 1 2 2 0 0 0-2 2v2M14 14.66V17a1 1 0 0 0 1 1 2 2 0 0 1 2 2v2M17.916 10H19.5A2.5 2.5 0 0 0 22 7.5V5a1 1 0 0 0-1-1h-3M4 22h16M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1zM6.084 10H4.5A2.5 2.5 0 0 1 2 7.5V5a1 1 0 0 1 1-1h3',
  },
];

export function Tabs({ selected, onSelect }: { selected: Tab; onSelect: (tab: Tab) => void }) {
  return (
    <nav className="tabs">
      {TABS.map(({ id, name, picture }) => (
        <button
          key={id}
          type="button"
          aria-current={id === selected ? 'page' : undefined}
          onClick={() => onSelect(id)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={picture} />
          </svg>
          {name}
        </button>
      ))}
    </nav>
  );
}
