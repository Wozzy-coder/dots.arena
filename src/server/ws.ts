import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Arena } from './arena';
import { createHub } from './hub';

/** Carries the spectator stream over the `ws` library on the Node server. */
export function attachSpectators(server: HttpServer, arena: Arena) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 }), hub = createHub(arena);
  server.on('upgrade', (q, sock, head) => {
    if (new URL(q.url ?? '/', 'http://x').pathname !== '/ws') return; const ip = q.socket.remoteAddress ?? '?';
    if (!hub.allowed(ip, q.headers.origin, q.headers.host)) { sock.write('HTTP/1.1 403 Forbidden\r\n\r\n'); sock.destroy(); return; }
    wss.handleUpgrade(q, sock, head, (ws: WebSocket) => {
      const link = hub.add({ send: (s) => ws.send(s), ready: () => ws.readyState === 1 && ws.bufferedAmount < 1_000_000 }, ip);
      ws.on('close', link.close); ws.on('error', () => ws.terminate()); ws.on('message', (raw) => link.message(String(raw)));
    });
  });
  const ping = setInterval(() => wss.clients.forEach((c) => c.ping()), 30_000); return () => { clearInterval(ping); hub.stop(); wss.close(); wss.clients.forEach((c) => c.terminate()); };
}
