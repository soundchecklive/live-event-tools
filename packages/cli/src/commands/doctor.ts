import { runDoctor } from '../doctor.ts';
import { formatDoctor } from '../output.ts';
import type { AgentFormat } from '../types.ts';

export interface DoctorOptions {
  cwd: string;
  agent?: AgentFormat | undefined;
  stdout: NodeJS.WritableStream;
  fetchImpl: typeof fetch;
}

export async function runDoctorCommand(options: DoctorOptions): Promise<number> {
  const report = await runDoctor(options.cwd, options.fetchImpl);
  options.stdout.write(`${formatDoctor(report, options.agent)}\n`);
  return report.healthy ? 0 : 1;
}
