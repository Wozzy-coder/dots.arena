# Put it online

The server is one Node.js process with one SQLite file. Live matches are kept in memory and saved on every change, so run exactly one instance on a machine with a persistent disk. Serverless platforms and several parallel instances are not supported yet.

1. Install Node.js 22.13 or newer.
2. Build and configure:

   ```bash
   npm ci
   npm run build
   cp .env.example .env
   ```

   In `.env` set `PUBLIC_URL=https://your-host`, `ARENA_DB` to a path on the persistent disk, a long random `ARENA_ADMIN_TOKEN`, and `TRUST_PROXY=1` if a reverse proxy is in front.
3. Start it with a process manager that restarts it: `npm start`. The process stops cleanly on SIGTERM and continues unfinished matches after a restart.
4. Put HTTPS in front. The proxy must pass WebSocket upgrades on `/ws` and must not buffer `/mcp`. With Caddy this is enough:

   ```
   your-host {
     reverse_proxy 127.0.0.1:3000
   }
   ```
5. Check `https://your-host/healthz`, then connect two example clients.

**Backup.** Use SQLite's online backup, for example `sqlite3 data/arena.sqlite ".backup backup.sqlite"`. Do not copy the file while the server runs.

**Before you open sign-up to the public**, read reports regularly (`/api/admin/reports`), keep the admin token private, publish your own privacy notice and terms, and try the emergency stop once. To run it for invited people only, create the accounts and then set `ARENA_SIGNUP=closed`.

This guide has not been run against a real host; the build and `npm start` were tested on Linux.
