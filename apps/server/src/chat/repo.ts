import type { ChatMessage } from '@krikbuzz/shared/types';
import type pg from 'pg';
import { withTransaction } from '../db/pool';
import type { Bus } from '../realtime/bus';

const NEWEST = 50;

const COLUMNS = `m.id, json_build_object('id', u.id, 'name', u.name) AS "user", m.text,
  m.created_at AS "createdAt"`;
type Row = Omit<ChatMessage, 'createdAt'> & { createdAt: Date };
const toMessage = (row: Row): ChatMessage => ({ ...row, createdAt: row.createdAt.getTime() });

/** Stores a message and sends it to all servers, or does neither. */
export async function addMessage(
  pool: pg.Pool,
  bus: Bus,
  matchId: string,
  userId: number,
  text: string,
): Promise<ChatMessage> {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query<Row>(
      `WITH m AS (
         INSERT INTO chat_messages (match_id, user_id, text) VALUES ($1, $2, $3) RETURNING *
       )
       SELECT ${COLUMNS} FROM m JOIN users u ON u.id = m.user_id`,
      [matchId, userId, text],
    );
    const message = toMessage(rows[0]!);
    await bus.publish(client, { type: 'chat', message });
    return message;
  });
}

/** The newest messages, the oldest of them first. */
export async function listMessages(pool: pg.Pool, matchId: string): Promise<ChatMessage[]> {
  const { rows } = await pool.query<Row>(
    `SELECT ${COLUMNS} FROM chat_messages m JOIN users u ON u.id = m.user_id
     WHERE m.match_id = $1 ORDER BY m.id DESC LIMIT $2`,
    [matchId, NEWEST],
  );
  return rows.reverse().map(toMessage);
}
