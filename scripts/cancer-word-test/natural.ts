/**
 * Checks on real people talking that the medicine help does no harm.
 * Uses PriMock57 (CC BY 4.0), mock doctor visits with no cancer medicines in them.
 *
 * Usage: npx tsx scripts/cancer-word-test/natural.ts --model ggml-small.bin --data <folder of patient .wav and .TextGrid>
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { buildSpeechPrompt, CANCER_WORDS, fixNearMisses } from '../../electron/cancer-words';

const run = promisify(execFile);
const arg = (name: string, fallback = '') => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : fallback;
};
const data = arg('data');
const out = arg('out', path.join(os.tmpdir(), 'cancer-word-test-natural'));
const PER_PERSON = 25;
const RATE = 16000 * 2;
const DICTIONARY = ['oxaliplatin', 'ondansetron', 'capecitabine', 'dexamethasone', 'pembrolizumab', 'filgrastim'];

interface Line { id: string; said: string }

const words = (text: string) => text.toLowerCase().replace(/<[^>]*>/g, ' ').replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ')
  .split(' ').filter((word) => word && !['um', 'uh', 'umm', 'uhh', 'mm', 'hmm', 'er', 'erm', 'ah'].includes(word));

function wrongWords(said: string[], heard: string[]): number {
  let row = heard.map((_, i) => i + 1);
  row.unshift(0);
  said.forEach((word, i) => {
    const next = [i + 1];
    heard.forEach((other, j) => next.push(Math.min(row[j + 1] + 1, next[j] + 1, row[j] + (word === other ? 0 : 1))));
    row = next;
  });
  return row[heard.length];
}

function wav(pcm: Buffer): Buffer {
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(16000, 24);
  head.writeUInt32LE(RATE, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([head, pcm]);
}

/** Cuts each recording into its written-down sentences. */
function cut(): Line[] {
  const lines: Line[] = [];
  for (const file of fs.readdirSync(data).filter((name) => name.endsWith('.TextGrid')).sort()) {
    const audio = fs.readFileSync(path.join(data, file.replace('.TextGrid', '.wav')));
    const pcm = audio.subarray(audio.indexOf('data') + 8);
    const parts = [...fs.readFileSync(path.join(data, file), 'utf8').matchAll(/xmin = ([\d.]+)\s+xmax = ([\d.]+)\s+text = "([^"]*)"/g)];
    parts.map(([, from, to, said]) => ({ from: Number(from), to: Number(to), said }))
      .filter((part) => words(part.said).length >= 6 && part.to - part.from < 28 && !/UNIN/.test(part.said))
      .slice(0, PER_PERSON)
      .forEach((part, i) => {
        const id = `${file.replace('.TextGrid', '')}-${i}`;
        const at = (seconds: number) => Math.round(seconds * 16000) * 2;
        fs.writeFileSync(path.join(out, `${id}.wav`), wav(pcm.subarray(at(part.from), at(part.to))));
        lines.push({ id, said: part.said });
      });
  }
  return lines;
}

async function transcribe(lines: Line[], label: string, prompt: string) {
  const args = ['-m', arg('model'), '--no-prints', '-nt', '--language', 'auto', '-otxt', ...(prompt ? ['--prompt', prompt] : [])];
  for (const line of lines) args.push('-f', path.join(out, `${line.id}.wav`), '-of', path.join(out, `${line.id}.${label}`));
  await run(arg('whisper', 'whisper-cli'), args, { maxBuffer: 1 << 26 });
}

async function main() {
  fs.mkdirSync(out, { recursive: true });
  const lines = cut();
  await Promise.all([transcribe(lines, 'plain', ''), transcribe(lines, 'prompt', buildSpeechPrompt(DICTIONARY))]);
  const total = lines.reduce((sum, line) => sum + words(line.said).length, 0);
  console.log(`${lines.length} sentences, ${total} words`);
  for (const label of ['plain', 'prompt']) {
    let wrong = 0;
    const added: string[] = [];
    for (const line of lines) {
      const fixed = fixNearMisses(fs.readFileSync(path.join(out, `${line.id}.${label}.txt`), 'utf8').trim());
      wrong += wrongWords(words(line.said), words(fixed.text));
      const said = words(line.said).join(' ');
      for (const name of CANCER_WORDS) {
        if (words(fixed.text).join(' ').includes(name) && !said.includes(name)) added.push(`${name} in "${fixed.text}"`);
      }
    }
    console.log(`${label === 'plain' ? 'Without' : 'With'} a dictionary: ${(100 * wrong / total).toFixed(1)}% of words wrong, ${added.length} medicines nobody said`);
    added.forEach((line) => console.log(`    ${line}`));
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
