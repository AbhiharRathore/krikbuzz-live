import type { Ball } from '@krikbuzz/shared/types';
import { useEffect, useState } from 'react';
import { fetchMatch, type MatchInfo, openSocket } from './api';
import { followMatch } from './followMatch';
import { createLiveMatch, type LiveMatch, NOTHING_YET } from './liveMatch';

const newestSeq = async () => (await fetchMatch()).latestSeq;

export function useLiveMatch(): LiveMatch {
  const [match, setMatch] = useState(NOTHING_YET);
  useEffect(() => {
    const following = createLiveMatch(
      (events) => followMatch({ connect: openSocket, newestSeq, ...events }),
      setMatch,
    );
    const wake = () => {
      if (document.visibilityState === 'visible') following.wake();
    };
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
      window.removeEventListener('online', wake);
      document.removeEventListener('visibilitychange', wake);
      following.stop();
    };
  }, []);
  return match;
}

/** The teams. A ball does not name them, so ask again whenever another team comes in to bat. */
export function useMatchInfo(ball: Ball | undefined): MatchInfo | null {
  const [info, setInfo] = useState<MatchInfo | null>(null);
  const fits = info?.cycle === ball?.cycle && info?.innings === ball?.innings;
  useEffect(() => {
    // If this fails, the next ball asks again.
    if (ball && !fits) fetchMatch().then(setInfo, () => {});
  }, [ball, fits]);
  return fits ? info : null;
}
