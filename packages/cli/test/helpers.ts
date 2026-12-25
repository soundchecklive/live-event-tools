import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function makeTempDir(prefix = 'soundchecklive-cli-'): string {
  return realpathSync(mkdtempSync(path.join(os.tmpdir(), prefix)));
}

export function removeTempDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

export function nullWritable(): NodeJS.WritableStream {
  const chunks: string[] = [];
  return {
    write(chunk: string) {
      chunks.push(chunk);
      return true;
    },
  } as unknown as NodeJS.WritableStream;
}

export class CapturingWritable {
  chunks: string[] = [];
  stream: NodeJS.WritableStream = {
    write: (chunk: string) => {
      this.chunks.push(chunk);
      return true;
    },
  } as unknown as NodeJS.WritableStream;

  text(): string {
    return this.chunks.join('');
  }
}
