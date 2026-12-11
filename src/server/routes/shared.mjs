import fs from 'node:fs/promises';
import path from 'node:path';
import { describePathMismatch, normalizeUserPath } from '../environment.mjs';
import { resolveRequestLang, ts } from '../i18n-server.mjs';
import { discoverProjects } from '../scanner.mjs';

export async function getRequestLang(ctx, req, url) {
  if (ctx?.lang) return ctx.lang;
  let prefs = null;
  try {
    prefs = ctx?.prefsStore ? await ctx.prefsStore.get() : null;
  } catch {
    prefs = null;
  }
  return resolveRequestLang(req, url, prefs);
}

export function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(body);
  return true;
}

export async function readJsonBody(req, maxBytes = 25 * 1024 * 1024, lang = 'en') {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new Error(ts(lang, 'server.errors.bodyTooLarge'));
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(ts(lang, 'server.errors.invalidJson'));
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(ts(lang, 'server.errors.expectedObject'));
  }
  return parsed;
}

export function buildManagedContentBases(paths, projectDirs = []) {
  const bases = [path.resolve(paths.pluginsDir), path.resolve(paths.globalSkillsDir)];
  for (const dir of projectDirs) {
    if (!dir) continue;
    const resolved = path.resolve(dir);
    bases.push(path.join(resolved, '.agents', 'plugins'), path.join(resolved, '.agents', 'skills'));
  }
  return Array.from(new Set(bases));
}

export function isAllowedManagedPath(targetPath, paths, activeProjectDir) {
  const resolved = path.resolve(targetPath);
  return buildManagedContentBases(paths, [activeProjectDir]).some((base) =>
    resolved.startsWith(base + path.sep)
  );
}

export function resolveUserPath(rawPath, envInfo) {
  const normalized = normalizeUserPath(rawPath, envInfo);
  if (!normalized) return '';
  if (envInfo?.kind === 'windows-local') {
    return path.win32.resolve(normalized);
  }
  return path.resolve(normalized);
}

export function pathsEqual(leftPath, rightPath, envInfo) {
  const isWin = envInfo?.kind === 'windows-local' || process.platform === 'win32';
  const left = isWin ? path.win32.resolve(leftPath).toLowerCase() : path.resolve(leftPath);
  const right = isWin ? path.win32.resolve(rightPath).toLowerCase() : path.resolve(rightPath);
  return left === right;
}

export async function resolveTrustedProjectDir(paths, rawProjectDir, envInfo) {
  if (!rawProjectDir || !String(rawProjectDir).trim()) return path.resolve(paths.defaultProjectDir);
  const resolved = resolveUserPath(rawProjectDir, envInfo);
  if (!resolved) return null;
  if (pathsEqual(resolved, paths.defaultProjectDir, envInfo)) return resolved;
  const projects = await discoverProjects({
    projectsRegistryDir: paths.projectsRegistryDir,
    customProjectsFile: paths.customProjectsFile,
    fallbackProjectDir: paths.defaultProjectDir,
  });
  return projects.some((p) => pathsEqual(p.path, resolved, envInfo)) ? resolved : null;
}

export async function collectRealSubdirRoots(baseDir) {
  const out = [];
  for (const dir of [baseDir, path.join(baseDir, '_disabled')]) {
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === '_disabled') continue;
        const full = path.join(dir, entry.name);
        const real = await fs.realpath(full).catch(() => null);
        if (real) out.push(real);
      }
    } catch {
      // Directory optional
    }
  }
  return out;
}

export async function resolvePathAllowingMissing(targetPath) {
  const resolved = path.resolve(targetPath);
  const directReal = await fs.realpath(resolved).catch(() => null);
  if (directReal) return directReal;

  // Reject dangling symlinks at the target itself
  const targetLstat = await fs.lstat(resolved).catch(() => null);
  if (targetLstat) return null;

  const missingParts = [path.basename(resolved)];
  let cursor = path.dirname(resolved);
  while (cursor && cursor !== path.dirname(cursor)) {
    const lstat = await fs.lstat(cursor).catch(() => null);
    if (lstat) {
      if (lstat.isSymbolicLink()) {
        const realCursor = await fs.realpath(cursor).catch(() => null);
        if (!realCursor) return null;
        const stat = await fs.stat(realCursor).catch(() => null);
        if (!stat?.isDirectory()) return null;
        return path.join(realCursor, ...missingParts.reverse());
      }
      if (!lstat.isDirectory()) return null;
      const realCursor = await fs.realpath(cursor).catch(() => null);
      return realCursor ? path.join(realCursor, ...missingParts.reverse()) : null;
    }
    missingParts.push(path.basename(cursor));
    cursor = path.dirname(cursor);
  }
  return null;
}

export async function isInsideRealManagedRoots(
  targetPath,
  paths,
  rawProjectDir,
  { allowNonexistentFile = false, envInfo } = {}
) {
  if (typeof targetPath !== 'string' || !targetPath.trim()) return false;
  const trustedProjectDir = await resolveTrustedProjectDir(paths, rawProjectDir, envInfo);
  if (!trustedProjectDir) return false;

  const candidateBases = [
    path.resolve(paths.geminiDir),
    path.resolve(paths.agentsReposDir),
    trustedProjectDir,
    ...(await collectRealSubdirRoots(paths.pluginsDir)),
    ...(await collectRealSubdirRoots(paths.globalSkillsDir)),
    ...(await collectRealSubdirRoots(path.join(trustedProjectDir, '.agents', 'plugins'))),
    ...(await collectRealSubdirRoots(path.join(trustedProjectDir, '.agents', 'skills'))),
  ];

  const realRoots = Array.from(
    new Set(
      (await Promise.all(candidateBases.map((b) => fs.realpath(b).catch(() => b)))).filter(Boolean)
    )
  );

  const resolvedTarget = resolveUserPath(targetPath, envInfo);
  const realTarget = allowNonexistentFile
    ? await resolvePathAllowingMissing(resolvedTarget)
    : await fs.realpath(resolvedTarget).catch(() => null);
  if (!realTarget) return false;

  return realRoots.some((root) => realTarget === root || realTarget.startsWith(root + path.sep));
}

export function isCopyableManagedSource(targetPath, paths, activeProjectDir, extraProjects = []) {
  if (typeof targetPath !== 'string' || !targetPath.trim()) return false;
  const resolved = path.resolve(targetPath);
  const bases = buildManagedContentBases(paths, [activeProjectDir, ...extraProjects.map((p) => p.path)]);
  if (!bases.some((base) => resolved.startsWith(base + path.sep))) return false;
  const segments = resolved.split(path.sep);
  if (segments.some((seg) => seg === '.git' || seg === '.env' || seg.startsWith('.env.'))) return false;
  return path.basename(resolved) !== '_disabled';
}

export async function saveCustomProject(customProjectsFile, folderPath, customName, envInfo, { lang = 'en' } = {}) {
  const mismatch = describePathMismatch(folderPath, envInfo, { lang });
  if (mismatch) {
    return { ok: false, status: 400, error: mismatch };
  }
  const resolved = resolveUserPath(folderPath, envInfo);
  if (!resolved) {
    return { ok: false, status: 400, error: ts(lang, 'server.errors.pasteFolderPath') };
  }
  let stat;
  try {
    stat = await fs.stat(resolved);
  } catch {
    return {
      ok: false,
      status: 400,
      error: ts(lang, 'server.errors.folderNotFound', { path: resolved }),
    };
  }
  if (!stat.isDirectory()) {
    return { ok: false, status: 400, error: ts(lang, 'server.errors.chooseFolderNotFile') };
  }

  let existing = [];
  try {
    const raw = await fs.readFile(customProjectsFile, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) existing = parsed;
  } catch {
    // First custom project
  }

  if (!existing.some((item) => path.resolve(item.path) === resolved)) {
    existing.push({
      path: resolved,
      name: customName?.trim() || path.basename(resolved),
      addedAt: new Date().toISOString(),
    });
    await fs.mkdir(path.dirname(customProjectsFile), { recursive: true });
    await fs.writeFile(customProjectsFile, JSON.stringify(existing, null, 2), 'utf8');
  }

  return { ok: true, path: resolved };
}

export function collectWatchKeys(scanResult) {
  const keys = [];
  for (const p of scanResult.plugins) {
    keys.push(
      p.scope === 'project'
        ? `plugin:project:${scanResult.activePaths.activeProjectDir}:${p.id}`
        : `plugin:${p.id}`
    );
  }
  for (const s of scanResult.globalSkills) keys.push(`skill:global:${s.id}`);
  for (const s of scanResult.projectSkills) keys.push(`skill:project:${scanResult.activePaths.activeProjectDir}:${s.id}`);
  return keys;
}

export function sortPinnedFirst(items) {
  return [...items].sort((a, b) => Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned)));
}
