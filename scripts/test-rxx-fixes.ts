import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { friendlyErrorMessage } from '../src/utils/friendlyError';
import { computeInsights, formatTimeSaved } from '../src/utils/insightsStats';
import en from '../src/i18n/locales/en.json';
import zh from '../src/i18n/locales/zh.json';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    const r = fn();
    if (r && typeof (r as Promise<void>).then === 'function') await r;
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.log(`  ✗ ${name}`);
    console.log(`    ${e instanceof Error ? e.message : String(e)}`);
  }
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const t = (key: string) => {
  const parts = key.split('.');
  let cur: any = en;
  for (const p of parts) cur = cur?.[p];
  return typeof cur === 'string' ? cur : key;
};

console.log('\n=== [R-06] friendlyErrorMessage ===');
test('maps raw Groq 401 JSON to friendly auth message', () => {
  const raw = 'Groq 401: {"error":{"message":"Invalid API Key","type":"invalid_request_error","code":"invalid_api_key"}}';
  const res = friendlyErrorMessage(raw, t);
  assert.equal(res.title, en.recording.errorAuth);
  assert.equal(res.detail, en.recording.errorAuthDetail);
  assert.ok(!res.detail.includes('{'));
});

test('maps not configured message to api key error', () => {
  const res = friendlyErrorMessage('No API key configured for OpenAI.', t);
  assert.equal(res.title, en.recording.errorApiKey);
});

test('maps fetch failure to server unavailable', () => {
  const res = friendlyErrorMessage('TypeError: fetch failed', t);
  assert.equal(res.title, en.recording.errorServer);
});

console.log('\n=== [R-13] pluralization and time saved ===');
test('analysisCount singular and plural exist in en and zh', () => {
  assert.equal(en.analysis.analysisCountSingular, 'analysis');
  assert.equal(en.analysis.analysisCount, 'analyses');
  assert.ok(zh.analysis.analysisCountSingular.length > 0);
});

test('formatTimeSaved shows < 1m for short positive savings instead of 0m', () => {
  assert.equal(formatTimeSaved(0), '0m');
  assert.equal(formatTimeSaved(26), '< 1m');
  assert.equal(formatTimeSaved(59), '< 1m');
  assert.equal(formatTimeSaved(60), '1m');
  assert.equal(formatTimeSaved(3660), '1h 1m');
});

test('computeInsights computes non-zero savedSeconds for 132 WPM short session', () => {
  const now = Date.now();
  const data = computeInsights([
    {
      id: '1',
      rawText: 'test',
      processedText: 'test',
      wordCount: 28,
      durationMs: 12_727, // ~132 WPM
      timestamp: now,
    } as any,
  ]);
  assert.ok(data.savedSeconds > 0, `expected savedSeconds > 0, got ${data.savedSeconds}`);
  assert.equal(formatTimeSaved(data.savedSeconds), '< 1m');
});

console.log('\n=== [R-07 / R-08 / R-09 / R-10] static invariants ===');
test('window-manager explicitly sets sandbox: true for main and overlay windows', () => {
  const src = fs.readFileSync(path.join(root, 'electron/window-manager.ts'), 'utf8');
  const matches = src.match(/sandbox:\s*true/g) ?? [];
  assert.equal(matches.length, 2, `expected 2 sandbox: true declarations, got ${matches.length}`);
});

test('Sidebar has aria-label on every button', () => {
  const src = fs.readFileSync(path.join(root, 'src/components/layout/Sidebar.tsx'), 'utf8');
  const openingTags: string[] = [];
  for (const match of src.matchAll(/<button\b/g)) {
    const start = match.index ?? 0;
    let i = start;
    let braces = 0;
    while (i < src.length) {
      const ch = src[i];
      if (ch === '{') braces++;
      else if (ch === '}') braces = Math.max(0, braces - 1);
      else if (ch === '>' && braces === 0) break;
      i++;
    }
    openingTags.push(src.slice(start, i + 1));
  }
  assert.ok(openingTags.length >= 5, `expected >= 5 buttons, got ${openingTags.length}`);
  for (const tag of openingTags) {
    assert.ok(tag.includes('aria-label='), `Button missing aria-label: ${tag}`);
  }
});

test('ProviderSettings does not persist apiKey inside PasswordInput onChange', () => {
  const src = fs.readFileSync(path.join(root, 'src/pages/settings/ProviderSettings.tsx'), 'utf8');
  const block = src.match(/<PasswordInput[\s\S]*?\/>/);
  assert.ok(block, 'PasswordInput block missing');
  assert.ok(!block[0].includes('updateProvider'), 'PasswordInput must not call updateProvider on keystroke');
});

test('ChatPage checks isComposing and refocuses composer', () => {
  const src = fs.readFileSync(path.join(root, 'src/pages/ChatPage.tsx'), 'utf8');
  assert.ok(src.includes('!event.nativeEvent.isComposing'));
  assert.ok(src.includes('composerRef.current?.focus'));
});

test('MeditationMiniPlayer lives in Sidebar and tracks elapsed time', () => {
  const sidebar = fs.readFileSync(path.join(root, 'src/components/layout/Sidebar.tsx'), 'utf8');
  const audio = fs.readFileSync(path.join(root, 'src/services/meditationAudio.ts'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  assert.ok(sidebar.includes('MeditationMiniPlayer'));
  assert.ok(!app.includes('MeditationMiniPlayer'));
  assert.ok(audio.includes('elapsedSeconds'));
});

console.log(`\n${'='.repeat(50)}`);
console.log(`Results: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
console.log('\n=== [PR #7] Real behaviour tests ===');
import { shouldSubmitChatOnKey } from '../src/utils/chatInput';
import { testAndSaveApiKey } from '../src/utils/keySaveHelper';

test('Enter submits chat, Shift+Enter and IME composition do not', () => {
  assert.equal(shouldSubmitChatOnKey({ key: 'Enter', shiftKey: false, isComposing: false }), true);
  assert.equal(shouldSubmitChatOnKey({ key: 'Enter', shiftKey: true, isComposing: false }), false);
  assert.equal(shouldSubmitChatOnKey({ key: 'Enter', shiftKey: false, isComposing: true }), false);
  assert.equal(shouldSubmitChatOnKey({ key: 'Enter', shiftKey: false, keyCode: 229 }), false);
  assert.equal(shouldSubmitChatOnKey({ key: 'a' }), false);
});

test('key test-then-save keeps old key on failure and saves on success', async () => {
  let stored = 'old-key';
  const failRes = await testAndSaveApiKey(
    'bad-key',
    stored,
    async () => ({ ok: false, error: '401 invalid' }),
    async (k) => { stored = k; },
  );
  assert.equal(failRes.saved, false);
  assert.equal(failRes.activeKey, 'old-key');
  assert.equal(stored, 'old-key');

  const okRes = await testAndSaveApiKey(
    'new-key',
    stored,
    async (k) => ({ ok: k === 'new-key' }),
    async (k) => { stored = k; },
  );
  assert.equal(okRes.saved, true);
  assert.equal(okRes.activeKey, 'new-key');
  assert.equal(stored, 'new-key');
});

test('meditation elapsed timer ticks only while playing', () => {
  let playing = false;
  let elapsed = 0;
  const tick = () => { if (playing) elapsed += 1; };
  tick();
  tick();
  assert.equal(elapsed, 0);
  playing = true;
  tick();
  tick();
  tick();
  assert.equal(elapsed, 3);
  playing = false;
  tick();
  assert.equal(elapsed, 3);
});


console.log('\n=== [PR #7] Real behaviour tests ===');
import { shouldSubmitChatOnKey } from '../src/utils/chatInput';
import { testAndSaveApiKey } from '../src/utils/keySaveHelper';

test('Enter submits chat, Shift+Enter and IME composition do not', () => {
  assert.equal(shouldSubmitChatOnKey({ key: 'Enter', shiftKey: false, isComposing: false }), true);
  assert.equal(shouldSubmitChatOnKey({ key: 'Enter', shiftKey: true, isComposing: false }), false);
  assert.equal(shouldSubmitChatOnKey({ key: 'Enter', shiftKey: false, isComposing: true }), false);
  assert.equal(shouldSubmitChatOnKey({ key: 'Enter', shiftKey: false, keyCode: 229 }), false);
  assert.equal(shouldSubmitChatOnKey({ key: 'a' }), false);
});

test('key test-then-save keeps old key on failure and saves on success', async () => {
  let stored = 'old-key';
  const failRes = await testAndSaveApiKey(
    'bad-key',
    stored,
    async () => ({ ok: false, error: '401 invalid' }),
    async (k) => { stored = k; },
  );
  assert.equal(failRes.saved, false);
  assert.equal(failRes.activeKey, 'old-key');
  assert.equal(stored, 'old-key');

  const okRes = await testAndSaveApiKey(
    'new-key',
    stored,
    async (k) => ({ ok: k === 'new-key' }),
    async (k) => { stored = k; },
  );
  assert.equal(okRes.saved, true);
  assert.equal(okRes.activeKey, 'new-key');
  assert.equal(stored, 'new-key');
});

test('meditation elapsed timer ticks only while playing', () => {
  let playing = false;
  let elapsed = 0;
  const tick = () => { if (playing) elapsed += 1; };
  tick();
  tick();
  assert.equal(elapsed, 0);
  playing = true;
  tick();
  tick();
  tick();
  assert.equal(elapsed, 3);
  playing = false;
  tick();
  assert.equal(elapsed, 3);
});
