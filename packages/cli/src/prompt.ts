import readline from 'node:readline/promises';

import type { ClientId, DetectionResult } from './types.ts';

export async function confirm(
  question: string,
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout
): Promise<boolean> {
  const rl = readline.createInterface({ input, output });
  try {
    const answer = await rl.question(`${question} [y/N] `);
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    rl.close();
  }
}

export async function selectClients(
  detections: DetectionResult[],
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout
): Promise<ClientId[]> {
  const rl = readline.createInterface({ input, output });
  try {
    output.write('Detected setup:\n');
    detections.forEach((detection, index) => {
      const reason = detection.reasons[0] ? ` (${detection.reasons[0]})` : '';
      output.write(`  ${index + 1}. ${detection.label} - ${detection.present ? 'detected' : 'not detected'}${reason}\n`);
    });
    const defaults = detections.filter((detection) => detection.present).map((detection) => detection.id);
    const defaultLabel = defaults.length > 0 ? defaults.join(',') : 'none';
    const answer = await rl.question(
      `Which clients should this configure? (comma-separated numbers, "all", or press enter for [${defaultLabel}]) `
    );
    const trimmed = answer.trim();
    if (trimmed === '') return defaults;
    if (/^all$/i.test(trimmed)) return detections.map((detection) => detection.id);
    const indices = trimmed
      .split(',')
      .map((part) => Number.parseInt(part.trim(), 10) - 1)
      .filter((index) => Number.isInteger(index) && index >= 0 && index < detections.length);
    return [...new Set(indices.map((index) => detections[index]?.id).filter((id): id is ClientId => id !== undefined))];
  } finally {
    rl.close();
  }
}
