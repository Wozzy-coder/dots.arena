import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Arena } from './arena';
import { createApp } from './app';
import { loadConfig } from './config';
import { NodeDb } from './db-node';
import { attachSpectators } from './ws';

if (existsSync('.env')) process.loadEnvFile('.env');
const cfg = loadConfig(), arena = new Arena(new NodeDb(cfg.dbPath), cfg);
await arena.start();
const { app, errors } = createApp(arena), server = createServer(app);
if (import.meta.env?.PROD) {
  const dir = fileURLToPath(new URL('../client/', import.meta.url));
  app.use(express.static(dir, { index: false, setHeaders: (res, p) => res.setHeader('Cache-Control', /[\\/]assets[\\/]/.test(p) ? 'public, max-age=31536000, immutable' : 'no-cache') }));
  // Every page starts from the same document. A missing file is not a page: after an update, browsers would keep the wrong answer for a part of the old version.
  app.get('/{*any}', (q, res) => { if (/\.\w+$/.test(q.path)) res.status(404).set('Cache-Control', 'no-store').type('txt').send('Not found'); else res.sendFile('index.html', { root: dir }); });
} else {
  const vite = await (await import('vite')).createServer({ server: { middlewareMode: true, hmr: { server } }, appType: 'spa' });
  app.use(vite.middlewares);
}
app.use(errors);
const detach = attachSpectators(server, arena);
server.listen(cfg.port, () => console.log(`DOTS ARENA  ${cfg.publicUrl}  (database: ${cfg.dbPath})`));
const quit = () => { detach(); arena.stop(); server.close(() => { arena.db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 3000).unref(); };
process.on('SIGINT', quit); process.on('SIGTERM', quit);
