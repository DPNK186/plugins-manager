import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const targetDir = path.join(os.homedir(), '.gemini', 'config', 'sidecars', 'kt08-skills-manager');
const targetJson = path.join(targetDir, 'sidecar.json');

await fs.mkdir(targetDir, { recursive: true });

try {
  await fs.access(targetJson);
  const backupName = `sidecar.json.${new Date().toISOString().replace(/[:.]/g, '-')}.bak`;
  const backupDir = path.join(repoRoot, '.local-data', 'backups');
  await fs.mkdir(backupDir, { recursive: true });
  await fs.copyFile(targetJson, path.join(backupDir, backupName));
} catch {
  // No existing sidecar.json to back up
}

const manifest = {
  command: process.execPath,
  args: [path.join(repoRoot, 'src', 'server', 'index.mjs')],
  restart_policy: 'always',
  display_name: 'Plugin and Skill Manager',
  description: 'Visual, 100% local, zero-telemetry manager for Antigravity plugins, skills, MCP servers, and rule files.',
  has_web_ui: true,
  ui_config: {
    display_name: 'Plugin and Skill Manager',
    views: [
      {
        path: '/',
        entrypoint: 'SIDECAR_UI_ENTRYPOINT_AUX_PANE',
        title: 'Plugin and Skill Manager',
      },
    ],
  },
};

await fs.writeFile(targetJson, JSON.stringify(manifest, null, 2), 'utf8');
console.log(`Registered native Antigravity Sidecar at ${targetJson}`);
