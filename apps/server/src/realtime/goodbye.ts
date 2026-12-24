import type { Closing } from '@krikbuzz/shared/types';
import type WebSocket from 'ws';

/**
 * Closes a connection, and says why in a normal message first. The proxy of Render's free plan
 * keeps our close codes to itself (decision A54), but it passes every message on.
 */
export function sayGoodbye(socket: WebSocket, code: number, message: string): void {
  const closing: Closing = { type: 'closing', code, message };
  socket.send(JSON.stringify(closing));
  socket.close(code, message);
}
