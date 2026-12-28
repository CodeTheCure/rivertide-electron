/**
 * Measures how often local Whisper gets cancer medicine names right.
 * Needs macOS. Nothing leaves the computer.
 *
 * Computer voices:  npx tsx scripts/cancer-word-test/run.ts --model ggml-small.bin
 * Real people:      add --people <folder>, see README.md
 * The reading list: npx tsx scripts/cancer-word-test/run.ts --sheet
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { buildSpeechPrompt, CANCER_WORDS, fixNearMisses } from '../../electron/cancer-words';
import { EVERYDAY, OTHER_MEDICINES, SENTENCES, TEST, TUNE } from './words';

const run = promisify(execFile);
const arg = (name: string, fallback = '') => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : fallback;
};

const model = arg('model');
const people = arg('people');
const set = arg('set', 'test') as 'tune' | 'test';
const out = arg('out', path.join(os.tmpdir(), people ? 'cancer-word-test-people' : 'cancer-word-test'));
const whisper = arg('whisper', 'whisper-cli');
if (process.argv.includes('--sheet')) {
  sheet().forEach((line, i) => console.log(`${String(i + 1).padStart(2, '0')}  ${line.said}`));
  process.exit(0);
}
if (!fs.existsSync(model)) throw new Error('Pass the Whisper model with --model');

const VOICES = set === 'tune' ? ['Samantha', 'Daniel', 'Rishi'] : ['Samantha', 'Daniel', 'Karen', 'Moira', 'Rishi'];
const HARM_VOICES = VOICES.slice(0, 3);
const DICTIONARY_SIZE = 6;

interface Clip { id: string; kind: 'medicine' | 'other' | 'everyday'; target: string; voice: string; said: string; wav: string; source?: string }

const names = set === 'tune' ? TUNE : TEST;
const half = <T,>(list: T[]) => list.filter((_, i) => (i % 2 === 0) === (set === 'tune'));
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);

const clips: Clip[] = [];
const add = (kind: Clip['kind'], target: string, voice: string, said: string) => {
  const id = `${kind}-${slug(target || said)}-${voice}`;
  clips.push({ id, kind, target, voice, said, wav: path.join(out, `${id}.wav`) });
};
if (people) {
  // One folder per person, one recording per line: 01.m4a, 02.m4a and so on.
  for (const person of fs.readdirSync(people).filter((name) => fs.statSync(path.join(people, name)).isDirectory()).sort()) {
    const files = fs.readdirSync(path.join(people, person));
    sheet().forEach((line, i) => {
      const file = files.find((name) => name.startsWith(`${String(i + 1).padStart(2, '0')}.`));
      if (file) clips.push({ ...line, id: `${slug(person)}-${i + 1}`, voice: person, wav: path.join(out, `${slug(person)}-${i + 1}.wav`), source: path.join(people, person, file) });
    });
  }
  if (clips.length === 0) throw new Error('No recordings found. Expected <folder>/<person>/01.m4a');
} else addComputerVoices();

function addComputerVoices() {
  names.forEach((name, i) => VOICES.forEach((voice, v) => add('medicine', name, voice, SENTENCES[(i + v) % 2](name))));
  half(OTHER_MEDICINES).forEach((name, i) => HARM_VOICES.forEach((voice, v) => add('other', name, voice, SENTENCES[(i + v) % 2](name))));
  half(EVERYDAY).forEach((said) => HARM_VOICES.forEach((voice) => add('everyday', '', voice, said)));
}

/** Every reported medicine once, then other medicines and everyday sentences. */
function sheet(): Pick<Clip, 'kind' | 'target' | 'said'>[] {
  return [
    ...TEST.map((target, i) => ({ kind: 'medicine' as const, target, said: SENTENCES[i % 2](target) })),
    ...OTHER_MEDICINES.filter((_, i) => i % 4 === 1).map((target, i) => ({ kind: 'other' as const, target, said: SENTENCES[i % 2](target) })),
    ...EVERYDAY.filter((_, i) => i % 2 === 1).map((said) => ({ kind: 'everyday' as const, target: '', said })),
  ];
}

async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
  }));
}

async function speak(clip: Clip, tries = 3): Promise<void> {
  if (clip.source) {
    await run('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', clip.source, clip.wav]);
    return;
  }
  const draft = `${clip.wav}.draft.wav`;
  try {
    await run('say', ['-v', clip.voice, '-o', draft, '--data-format=LEI16@16000', clip.said], { timeout: 10_000, killSignal: 'SIGKILL' });
    fs.renameSync(draft, clip.wav);
  } catch (e) {
    if (tries <= 1) throw e;
    await speak(clip, tries - 1);
  }
}

/** Same flags as the app, plus one text file per clip. */
async function transcribe(batch: Clip[], label: string, prompt: string) {
  if (batch.length === 0) return;
  const args = ['-m', model, '--no-prints', '-nt', '--language', 'auto', '-otxt'];
  if (prompt) args.push('--prompt', prompt);
  for (const clip of batch) args.push('-f', clip.wav, '-of', path.join(out, `${clip.id}.${label}`));
  await run(whisper, args, { maxBuffer: 1 << 26 });
}
const read = (clip: Clip, label: string) => fs.readFileSync(path.join(out, `${clip.id}.${label}.txt`), 'utf8').trim();

const has = (text: string, word: string) => ` ${text.toLowerCase().replace(/[^a-z]+/g, ' ')} `.includes(` ${word.toLowerCase()} `);
const REAL = [...new Set([...CANCER_WORDS, ...OTHER_MEDICINES])];

async function main() {
  fs.mkdirSync(out, { recursive: true });
  // One at a time, `say` can hang when several run together.
  for (const clip of clips.filter((c) => !fs.existsSync(c.wav))) await speak(clip);

  // Each medicine is tested with a six word dictionary that includes it, as a patient's might.
  const groups = Array.from({ length: Math.ceil(names.length / DICTIONARY_SIZE) }, (_, i) =>
    names.filter((_n, at) => at % Math.ceil(names.length / DICTIONARY_SIZE) === i));
  const groupOf = (clip: Clip, i: number) => (clip.kind === 'medicine' ? groups.findIndex((g) => g.includes(clip.target)) : i % groups.length);

  const jobs = [
    () => transcribe(clips, 'plain', ''),
    ...groups.map((group, g) => () => transcribe(clips.filter((c, i) => groupOf(c, i) === g), 'prompt', buildSpeechPrompt(group))),
  ];
  await pool(jobs, 2, (job) => job());

  const versions: Record<string, (clip: Clip) => string> = {
    'Before': (c) => read(c, 'plain'),
    'Dictionary sent to Whisper': (c) => read(c, 'prompt'),
    'Near misses fixed': (c) => fixNearMisses(read(c, 'plain')).text,
    'Both': (c) => fixNearMisses(read(c, 'prompt')).text,
  };
  const rows = Object.entries(versions).map(([name, get]) => {
    const wrong: string[] = [];
    const score = { right: 0, medicines: 0, everydayChanged: 0, everyday: 0 };
    for (const clip of clips) {
      const text = get(clip);
      const others = REAL.filter((word) => word.toLowerCase() !== clip.target && has(text, word));
      if (others.length > 0) wrong.push(`${clip.target || 'everyday'} (${clip.voice}) → ${others.join(', ')}`);
      if (clip.kind === 'medicine') { score.medicines++; if (has(text, clip.target)) score.right++; }
      if (clip.kind === 'everyday') { score.everyday++; if (text !== read(clip, 'plain')) score.everydayChanged++; }
    }
    return { name, ...score, wrong };
  });

  for (const row of rows) {
    console.log(`${row.name}: ${row.right}/${row.medicines} right (${Math.round((100 * row.right) / row.medicines)}%), ` +
      `${row.wrong.length} wrong medicine, ${row.everydayChanged}/${row.everyday} everyday sentences differ`);
    for (const line of row.wrong) console.log(`    ${line}`);
  }
  const detail = clips.map((c) => ({ id: c.id, kind: c.kind, target: c.target, voice: c.voice, said: c.said, plain: read(c, 'plain'), prompt: read(c, 'prompt'), both: versions['Both'](c) }));
  fs.writeFileSync(path.join(out, `results-${people ? 'people' : set}.json`), JSON.stringify({ rows, detail }, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });
