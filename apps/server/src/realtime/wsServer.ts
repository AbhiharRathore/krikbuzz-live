import type { Server } from 'node:http';
import { EMPTY_SCOREBOARD } from '@krikbuzz/shared/scoring';
import type { Hello } from '@krikbuzz/shared/types';
import { WebSocketServer } from 'ws';
import { openOver } from '../matches/openOver';
import { parseSince } from '../matches/parseSince';
import { sayGoodbye } from './goodbye';
import type { Hub } from './hub';
import { replay } from './replay';
import type { RingBuffer } from './ringBuffer';

const BAD_REQUEST = 4400;
const MATCH_NOT_FOUND = 4404;

export interface LiveMatch {
  matchId: string;
  ring: RingBuffer;
  hub: Hub;
}

/** WS /ws?matchId=<id>&since=<seq>. Without `since`, a client gets only new balls. */
export function acceptWebSockets(server: Server, { matchId, ring, hub }: LiveMatch): void {
  // Clients never send us anything but pongs, so a large message can only be an attack.
  const sockets = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 });

  sockets.on('connection', (socket, request) => {
    socket.on('error', () => socket.terminate());
    const params = new URL(request.url ?? '', 'http://localhost').searchParams;
    const askedMatch = params.get('matchId');
    const askedSince = params.has('since') ? parseSince(params.get('since')) : ring.latestSeq;

    if (!askedMatch) return sayGoodbye(socket, BAD_REQUEST, 'matchId is missing');
    if (askedMatch !== matchId)
      return sayGoodbye(socket, MATCH_NOT_FOUND, 'There is no such match');
    if (askedSince === null) return sayGoodbye(socket, BAD_REQUEST, 'since must be 0 or more');

    // The order matters. Once the client is in the hub, every new ball waits for it, so nothing
    // can be missed between reading the old balls and going live.
    const client = hub.add(socket);
    const hello: Hello = {
      type: 'hello',
      matchId,
      latestSeq: ring.latestSeq,
      oldestSeq: ring.oldestSeq,
      scoreboard: ring.latest?.score ?? EMPTY_SCOREBOARD,
      predictionWindow: openOver(ring.latest),
    };
    socket.send(JSON.stringify(hello));
    if (hub.latestSplit) socket.send(hub.latestSplit);
    if (hub.latestSummary) socket.send(hub.latestSummary);
    replay(client, ring, Math.min(askedSince, ring.latestSeq)).catch((err: unknown) => {
      console.error('Replay failed:', err instanceof Error ? err.message : err);
      socket.terminate(); // the client reconnects and tries again
    });
  });
}
