import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describePathMismatch,
  detectEnvironment,
  normalizeUserPath,
} from '../src/server/environment.mjs';

test('detectEnvironment classifies Windows Local, Ubuntu WSL, Linux, and macOS deterministically', () => {
  const win = detectEnvironment({ platform: 'win32', env: {} });
  assert.equal(win.kind, 'windows-local');
  assert.equal(win.label, 'Windows Local');
  assert.equal(win.badgeTone, 'accent');
  assert.equal(win.distro, null);
  assert.ok(win.pathHint && win.pathHint.length > 5);

  const wslEnv = detectEnvironment({
    platform: 'linux',
    env: { WSL_DISTRO_NAME: 'Ubuntu-24.04' },
    procVersion: '',
  });
  assert.equal(wslEnv.kind, 'ubuntu-wsl');
  assert.equal(wslEnv.label, 'Ubuntu WSL');
  assert.equal(wslEnv.badgeTone, 'ok');
  assert.equal(wslEnv.distro, 'Ubuntu-24.04');
  assert.ok(wslEnv.pathHint && wslEnv.pathHint.length > 5);

  const wslProc = detectEnvironment({
    platform: 'linux',
    env: {},
    procVersion: 'Linux version 6.6.87.2-microsoft-standard-WSL2 (ubuntu)',
  });
  assert.equal(wslProc.kind, 'ubuntu-wsl');
  assert.equal(wslProc.label, 'Ubuntu WSL');
  assert.equal(wslProc.badgeTone, 'ok');

  const linux = detectEnvironment({
    platform: 'linux',
    env: {},
    procVersion: 'Linux version 6.8.0-generic',
  });
  assert.equal(linux.kind, 'linux');
  assert.equal(linux.label, 'Linux');
  assert.equal(linux.badgeTone, 'off');
  assert.equal(linux.distro, null);

  const mac = detectEnvironment({ platform: 'darwin', env: {} });
  assert.equal(mac.kind, 'macos');
  assert.equal(mac.label, 'macOS');
  assert.equal(mac.badgeTone, 'off');
  assert.equal(mac.distro, null);
});

test('normalizeUserPath converts Windows, WSL UNC, /mnt, quoted, and tilde paths cleanly', () => {
  const wsl = { kind: 'ubuntu-wsl' };
  assert.equal(normalizeUserPath('C:\\Users\\Alice\\proj', wsl), '/mnt/c/Users/Alice/proj');
  assert.equal(normalizeUserPath('D:/work/my app/', wsl), '/mnt/d/work/my app');
  assert.equal(normalizeUserPath('"C:\\Users\\Alice\\quoted"', wsl), '/mnt/c/Users/Alice/quoted');
  assert.equal(normalizeUserPath('\\\\wsl$\\Ubuntu\\home\\alice\\proj', wsl), '/home/alice/proj');
  assert.equal(normalizeUserPath('\\\\wsl.localhost\\Ubuntu-24.04\\home\\alice\\proj', wsl), '/home/alice/proj');
  assert.equal(normalizeUserPath('~/projects/demo', wsl, { homedir: '/home/alice' }), '/home/alice/projects/demo');
  assert.equal(normalizeUserPath('/home/alice/proj', wsl), '/home/alice/proj');

  const win = { kind: 'windows-local' };
  assert.equal(normalizeUserPath('/mnt/c/Users/Alice/proj', win), 'C:\\Users\\Alice\\proj');
  assert.equal(normalizeUserPath('/mnt/d', win), 'D:\\');
  assert.equal(normalizeUserPath('C:/Users/Alice/proj', win), 'C:\\Users\\Alice\\proj');
  assert.equal(normalizeUserPath('~/proj', win, { homedir: 'C:\\Users\\Alice' }), 'C:\\Users\\Alice\\proj');

  const linux = { kind: 'linux' };
  assert.equal(normalizeUserPath("'/home/alice/my repo'", linux), '/home/alice/my repo');
  assert.equal(normalizeUserPath('~/my-app', linux, { homedir: '/home/alice' }), '/home/alice/my-app');

  const mac = { kind: 'macos' };
  assert.equal(normalizeUserPath('~/Sites/app', mac, { homedir: '/Users/alice' }), '/Users/alice/Sites/app');
});

test('describePathMismatch returns plain-English help for incompatible paths and null for valid/convertible ones', () => {
  const wsl = { kind: 'ubuntu-wsl' };
  const win = { kind: 'windows-local' };
  const linux = { kind: 'linux' };
  const mac = { kind: 'macos' };

  assert.equal(describePathMismatch('C:\\Users\\foo', wsl), null);
  assert.equal(describePathMismatch('/mnt/c/Users/foo', win), null);
  assert.equal(describePathMismatch('/home/alice/proj', wsl), null);
  assert.equal(describePathMismatch('C:\\Users\\foo', win), null);

  const winOnLinux = describePathMismatch('C:\\Users\\foo', linux);
  assert.ok(winOnLinux && winOnLinux.length > 15);
  assert.match(winOnLinux, /Windows/i);

  const winOnMac = describePathMismatch('D:/work/app', mac);
  assert.ok(winOnMac && winOnMac.length > 15);
  assert.match(winOnMac, /Windows/i);

  const linuxOnWin = describePathMismatch('/home/alice/proj', win);
  assert.ok(linuxOnWin && linuxOnWin.length > 15);
  assert.match(linuxOnWin, /Windows/i);
});
