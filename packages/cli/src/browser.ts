import { spawn } from 'node:child_process';

import { isSafeToOpen } from './urls.ts';

export type Spawner = typeof spawn;

function commandFor(url: string, platform: NodeJS.Platform): { command: string; args: string[] } {
  if (platform === 'darwin') return { command: 'open', args: [url] };
  if (platform === 'win32') return { command: 'cmd', args: ['/c', 'start', '""', url] };
  return { command: 'xdg-open', args: [url] };
}

export function bestEffortOpenInBrowser(url: string, platform: NodeJS.Platform = process.platform, spawnImpl: Spawner = spawn): boolean {
  if (!isSafeToOpen(url)) return false;
  try {
    const { command, args } = commandFor(url, platform);
    const child = spawnImpl(command, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}
