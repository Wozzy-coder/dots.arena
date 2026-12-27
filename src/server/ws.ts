import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Arena } from './arena';
import { createHub } from './hub';

/** Carries the spectator stream over the `ws` library on the Node server. */
export function attachSpectators(server: HttpServer, arena: Arena) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 }), hub = createHub(arena);
  server.on('upgrade', (q, sock, head) => {
    // From here on the socket is ours: one that breaks must not end the process, and neither may an address that cannot be read.
    sock.on('error', () => sock.destroy());
    // During development the tools of the page listen on the same server. Otherwise nobody else would ever answer.
    if ((q.url ?? '').split('?')[0] !== '/ws') { if (server.listenerCount('upgrade') === 1) { sock.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n'); sock.destroy(); } return; }
    // Behind a proxy the address of the visitor is the last one in the list, as everywhere else (`trust proxy` in app.ts).
    const ip = (arena.cfg.trustProxy && String(q.headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim()) || (q.socket.remoteAddress ?? '?');
    if (!hub.allowed(ip, q.headers.origin, q.headers.host)) { sock.write('HTTP/1.1 403 Forbidden\r\n\r\n'); sock.destroy(); return; }
    wss.handleUpgrade(q, sock, head, (ws: WebSocket) => {
      const link = hub.add({ send: (s) => ws.send(s), ready: () => ws.readyState === 1 && ws.bufferedAmount < 1_000_000 }, ip);
      ws.on('close', link.close); ws.on('error', () => ws.terminate()); ws.on('message', (raw) => link.message(String(raw)));
    });
  });
  const ping = setInterval(() => wss.clients.forEach((c) => c.ping()), 30_000); return () => { clearInterval(ping); hub.stop(); wss.close(); wss.clients.forEach((c) => c.terminate()); };
}
