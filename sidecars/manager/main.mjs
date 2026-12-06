import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAppServer } from '../../src/server/index.mjs';

const isDirectRun = (() => {
  if (!process.argv[1]) return false;
  const resolveReal = (p) => {
    try {
      return realpathSync(p);
    } catch {
      return path.resolve(p);
    }
  };
  return resolveReal(process.argv[1]) === resolveReal(fileURLToPath(import.meta.url));
})();

if (isDirectRun) {
  let srv = null;
  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      if (srv) await srv.stop();
    } finally {
      process.exit(0);
    }
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  srv = createAppServer();
  const port = await srv.start();
  const mode = process.env.ANTIGRAVITY_SIDECAR_WEB_PORT ? 'sidecar' : 'local-preview';
  console.log(`[plugins-manager] listening on http://127.0.0.1:${port} (mode: ${mode})`);
}
