/**
 * Unit tests for cancer-words.ts: the Whisper prompt and near-miss fixes.
 *
 * Usage: npx tsx scripts/test-cancer-words.ts
 */
import assert from 'node:assert/strict';
import { buildSpeechPrompt, CANCER_WORDS, fixNearMisses } from '../electron/cancer-words';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.log(`  ✗ ${name}`);
    console.log(`    ${e instanceof Error ? e.message : String(e)}`);
  }
}

const same = (text: string) => assert.equal(fixNearMisses(text).text, text);

console.log('\n=== prompt ===');
test('empty dictionary → no prompt', () => { assert.equal(buildSpeechPrompt([]), ''); });
test('newest words come first', () => { assert.match(buildSpeechPrompt(['Ellis', 'oxaliplatin']), /on oxaliplatin, Ellis\./); });
test('stays inside the limit and keeps the newest', () => {
  const words = Array.from({ length: 300 }, (_, i) => `medicine${i}`);
  const prompt = buildSpeechPrompt(words);
  assert.ok(prompt.length < 520);
  assert.ok(prompt.includes('medicine299') && !prompt.includes('medicine0,'));
});
test('Chinese gets a bare list', () => {
  assert.equal(buildSpeechPrompt(['oxaliplatin'], true), 'oxaliplatin.');
  assert.equal(buildSpeechPrompt(['奥沙利铂']), '奥沙利铂.');
});

console.log('\n=== near misses ===');
test('fixes a misspelling', () => { assert.equal(fixNearMisses('starting Capacitabine, then rest.').text, 'starting capecitabine, then rest.'); });
test('fixes a name heard as two words', () => { assert.equal(fixNearMisses('on Phil Grastim now').text, 'on filgrastim now'); });
test('reports what it changed', () => { assert.deepEqual(fixNearMisses('Capacitabine').fixes, [{ heard: 'Capacitabine', word: 'capecitabine' }]); });
test('leaves every listed name alone', () => { for (const word of CANCER_WORDS) same(`I took ${word} today.`); });
test('does not pick between vincristine and vinblastine', () => { same('I had vinclastine today.'); });
test('never swaps in a different medicine', () => {
  for (const name of ['clonazepam', 'cetirizine', 'hydralazine', 'hydroxyzine', 'infliximab', 'omalizumab', 'cyclosporine', 'prednisone', 'methadone']) same(`I took ${name} today.`);
});
test('leaves ordinary sentences alone', () => {
  same('I sat outside with Christine and we talked.');
  same('Please file my tax return before the weekend.');
  same('今天下午感觉很累。');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
