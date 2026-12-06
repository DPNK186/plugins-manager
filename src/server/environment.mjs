import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ts } from './i18n-server.mjs';

let cachedProcVersion = null;

function readHostProcVersion() {
  if (cachedProcVersion !== null) return cachedProcVersion;
  try {
    cachedProcVersion = fs.readFileSync('/proc/version', 'utf8');
  } catch {
    cachedProcVersion = '';
  }
  return cachedProcVersion;
}

function unwrapQuotedPath(rawPath) {
  let s = String(rawPath ?? '').trim();
  if (
    s.length >= 2 &&
    ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))
  ) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

/**
 * Detects whether the local server is running under Windows Local, Ubuntu WSL, Linux, or macOS.
 */
export function detectEnvironment({ platform = process.platform, env = process.env, procVersion, lang = 'en' } = {}) {
  if (platform === 'win32') {
    return {
      kind: 'windows-local',
      label: 'Windows Local',
      badgeTone: 'accent',
      distro: null,
      pathHint: ts(lang, 'server.env.winHint', {}, 'Use Windows paths like C:\\Users\\... (or /mnt/c/... which converts automatically).'),
    };
  }

  if (platform === 'darwin') {
    return {
      kind: 'macos',
      label: 'macOS',
      badgeTone: 'off',
      distro: null,
      pathHint: ts(lang, 'server.env.macHint', {}, 'Use macOS paths starting with /Users/... or ~/.'),
    };
  }

  if (platform === 'linux') {
    const distro = env?.WSL_DISTRO_NAME ? String(env.WSL_DISTRO_NAME).trim() : null;
    const versionText =
      procVersion !== undefined
        ? String(procVersion)
        : process.platform === 'linux'
          ? readHostProcVersion()
          : '';
    const isWsl = Boolean(distro || env?.WSL_INTEROP || /microsoft|wsl/i.test(versionText));

    if (isWsl) {
      return {
        kind: 'ubuntu-wsl',
        label: 'Ubuntu WSL',
        badgeTone: 'ok',
        distro: distro || 'WSL',
        pathHint: ts(lang, 'server.env.wslHint', {}, 'Supports Linux paths (/home/...), ~/, and Windows paths (C:\\... -> /mnt/c/...).'),
      };
    }

    return {
      kind: 'linux',
      label: 'Linux',
      badgeTone: 'off',
      distro: null,
      pathHint: ts(lang, 'server.env.linuxHint', {}, 'Use Linux paths starting with / or ~/.'),
    };
  }

  return {
    kind: 'linux',
    label: 'Linux',
    badgeTone: 'off',
    distro: null,
    pathHint: ts(lang, 'server.env.fallbackHint', {}, 'Use local folder paths starting with / or ~/.'),
  };
}

/**
 * Normalizes user-entered paths cleanly across Windows Local, Ubuntu WSL, Linux, and macOS.
 */
export function normalizeUserPath(rawPath, envInfo = detectEnvironment(), { homedir } = {}) {
  const s = unwrapQuotedPath(rawPath);
  if (!s) return '';

  const kind = envInfo?.kind || 'linux';
  const baseHome = homedir || os.homedir();

  if (s === '~') return baseHome;
  if (s.startsWith('~/') || s.startsWith('~\\')) {
    const rest = s.slice(2);
    if (kind === 'windows-local') {
      return path.win32.join(baseHome, rest.replace(/\//g, '\\'));
    }
    return path.posix.join(baseHome, rest.replace(/\\/g, '/'));
  }

  if (kind === 'ubuntu-wsl') {
    const uncMatch = s.match(/^(?:\\\\|\/\/)(?:wsl\$|wsl\.localhost)[\\/]([^\\/]+)(?:[\\/](.*))?$/i);
    if (uncMatch) {
      const rest = (uncMatch[2] || '').replace(/\\/g, '/').replace(/\/+$/, '');
      return rest ? `/${rest}` : '/';
    }

    const winDriveMatch = s.match(/^([A-Za-z]):[\\/](.*)$/);
    if (winDriveMatch) {
      const drive = winDriveMatch[1].toLowerCase();
      const rest = winDriveMatch[2].replace(/\\/g, '/').replace(/\/+$/, '');
      return rest ? `/mnt/${drive}/${rest}` : `/mnt/${drive}`;
    }

    return s.length > 1 ? s.replace(/\/+$/, '') : s;
  }

  if (kind === 'windows-local') {
    const mntMatch = s.match(/^\/mnt\/([A-Za-z])(?:\/(.*))?$/i);
    if (mntMatch) {
      const drive = mntMatch[1].toUpperCase();
      const rest = (mntMatch[2] || '').replace(/\//g, '\\').replace(/\\+$/, '');
      return rest ? `${drive}:\\${rest}` : `${drive}:\\`;
    }

    const driveMatch = s.match(/^([A-Za-z]):[\\/](.*)$/);
    if (driveMatch) {
      const drive = driveMatch[1].toUpperCase();
      const rest = driveMatch[2].replace(/\//g, '\\').replace(/\\+$/, '');
      return rest ? `${drive}:\\${rest}` : `${drive}:\\`;
    }
  }

  return s;
}

/**
 * Returns a plain-English explanation when a path format belongs to a different OS environment.
 */
export function describePathMismatch(rawPath, envInfo = detectEnvironment(), { lang = 'en' } = {}) {
  const s = unwrapQuotedPath(rawPath);
  if (!s) return null;

  const kind = envInfo?.kind || 'linux';
  const isWinDrive = /^[A-Za-z]:[\\/]/.test(s);
  const isWslUnc = /^(?:\\\\|\/\/)(?:wsl\$|wsl\.localhost)[\\/]/i.test(s);

  if ((kind === 'linux' || kind === 'macos') && (isWinDrive || isWslUnc)) {
    return ts(
      lang,
      'server.env.winMismatch',
      { label: envInfo.label },
      `That looks like a Windows folder path, which cannot be opened directly on ${envInfo.label}. Please paste a local path starting with / or ~/.`
    );
  }

  if (kind === 'windows-local' && s.startsWith('/') && !/^\/mnt\/[A-Za-z](?:\/|$)/i.test(s)) {
    return ts(
      lang,
      'server.env.linuxMismatch',
      {},
      'That looks like a Linux folder path, which cannot be opened directly in Windows Local mode. Please paste a Windows path like C:\\... or a /mnt/c/... path.'
    );
  }

  return null;
}
