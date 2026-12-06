import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const APP_ROOT = path.resolve(__dirname, '..', '..');

export function resolveRecommendedDefaults() {
  return {
    geminiDir: path.join(os.homedir(), '.gemini'),
    defaultProjectDir: APP_ROOT,
  };
}

/**
 * Resolves filesystem paths used by the manager without modifying global defaults unless configured.
 */
export function resolveManagerPaths(options = {}) {
  const recommended = resolveRecommendedDefaults();
  const geminiDir = options.geminiDir
    || process.env.AGY_MANAGER_GEMINI_DIR
    || recommended.geminiDir;

  const configDir = path.join(geminiDir, 'config');
  const dataDir = options.dataDir
    || process.env.AGY_MANAGER_DATA_DIR
    || path.join(APP_ROOT, '.local-data');

  const defaultProjectDir = options.defaultProjectDir
    || process.env.AGY_MANAGER_PROJECT_DIR
    || recommended.defaultProjectDir;

  const trashDir = options.trashDir
    || process.env.AGY_MANAGER_TRASH_DIR
    || path.join(os.homedir(), '.local', 'share', 'Trash');

  const agentsReposDir = options.agentsReposDir
    || process.env.AGY_MANAGER_REPOS_DIR
    || path.join(os.homedir(), '.agents-repos');

  return {
    appRoot: APP_ROOT,
    geminiDir,
    configDir,
    pluginsDir: path.join(configDir, 'plugins'),
    globalSkillsDir: path.join(configDir, 'skills'),
    globalRulesDir: path.join(configDir, 'rules'),
    globalAgentsDir: path.join(configDir, 'agents'),
    globalMcpConfigPath: path.join(configDir, 'mcp_config.json'),
    projectsRegistryDir: path.join(configDir, 'projects'),
    configJsonPath: path.join(configDir, 'config.json'),
    sidecarDir: options.sidecarDir || path.join(configDir, 'sidecars', 'kt08-skills-manager'),
    antigravityMcpDir: options.antigravityMcpDir || path.join(geminiDir, 'antigravity', 'mcp'),
    agentsReposDir,
    dataDir,
    backupDir: path.join(dataDir, 'backups'),
    seenStateFile: path.join(dataDir, 'seen-items.json'),
    pinsFile: path.join(dataDir, 'pins.json'),
    learnedFile: path.join(dataDir, 'learned.json'),
    preferencesFile: path.join(dataDir, 'preferences.json'),
    tagsFile: path.join(dataDir, 'tags.json'),
    presetsFile: path.join(dataDir, 'presets.json'),
    githubCacheFile: path.join(dataDir, 'github-cache.json'),
    linkedReposFile: path.join(dataDir, 'linked-repos.json'),
    isolationFile: path.join(dataDir, 'project-isolation.json'),
    recommendationsFile: path.join(APP_ROOT, 'data', 'recommendations.json'),
    registriesFile: options.registriesFile || path.join(APP_ROOT, 'data', 'registries.json'),
    customRegistriesFile: path.join(dataDir, 'custom-registries.json'),
    leaderboardCacheFile: path.join(dataDir, 'leaderboard-cache.json'),
    agentsRegistryFile: options.agentsRegistryFile || path.join(APP_ROOT, 'data', 'agents-registry.json'),
    customAgentsFile: options.customAgentsFile || path.join(dataDir, 'custom-agents.json'),
    archivesDir: options.archivesDir || path.join(dataDir, 'archives'),
    githubBackupAuthFile: options.githubBackupAuthFile || path.join(dataDir, 'github-backup-auth.json'),
    localesDir: options.localesDir || path.join(APP_ROOT, 'locales'),
    customProjectsFile: path.join(dataDir, 'custom-projects.json'),
    trashDir,
    defaultProjectDir,
    webDir: path.join(APP_ROOT, 'src', 'web'),
  };
}
