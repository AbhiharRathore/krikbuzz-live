import { useEffect } from 'react';
import { count } from '../live/describe';
import { fan, useFan } from '../live/fan';
import { standing } from '../live/guess';

/** Everybody who has guessed, best first. */
export function Ranking() {
  useEffect(() => fan.watchRanking(), []);
  const ranking = useFan((state) => state.ranking);
  const user = useFan((state) => state.session?.user);
  const mine = ranking && standing(ranking, user?.id);

  return (
    <>
      <div className="standing">
        <h2>
          {mine ? `You are number ${mine.rank}` : ranking ? 'Guess an over to get a rank' : '–'}
        </h2>
        {mine && <b>{count(mine.points, 'point')}</b>}
      </div>
      {mine && <p className="muted">{mine.text}</p>}
      <ol className="ranking">
        {ranking?.map(({ rank, userId, name, points }) => (
          <li key={userId} className={userId === user?.id ? 'me' : undefined}>
            <span>{rank}.</span>
            <span>{userId === user?.id ? 'You' : name}</span>
            <b>{points}</b>
          </li>
        ))}
      </ol>
      <p className="muted">
        {user ? `You are logged in as ${user.name}. ` : 'You are not logged in. '}
        <button type="button" className="link" onClick={user ? fan.logOut : () => void fan.login()}>
          {user ? 'Log out' : 'Log in'}
        </button>
      </p>
    </>
  );
}
