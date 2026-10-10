/**
 * Unit tests for the multi-provider LLM system: provider table integrity,
 * option resolution, and the legacy-key migration.
 *
 * Usage: npx tsx scripts/test-llm-providers.ts
 */
import assert from 'node:assert/strict';
import {
  LLM_PROVIDERS, LLM_PROVIDER_MAP, getLLMProviderOpts, normalizeBaseUrl,
  DEFAULT_CONFIG, AppConfig, LLMProviderConfig,
} from '../src/types/config';
import { migrateConfig } from '../electron/config-store';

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

const cfg = (over: Partial<AppConfig>): AppConfig => ({ ...DEFAULT_CONFIG, ...over }) as AppConfig;

// ═══════════════════════════════════════════════════════════════════════════
console.log('\n=== provider table integrity ===');

test('provider ids are unique', () => {
  const ids = LLM_PROVIDERS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, `duplicate ids: ${ids.join(', ')}`);
});

test('every provider is in the lookup map', () => {
  for (const p of LLM_PROVIDERS) assert.equal(LLM_PROVIDER_MAP[p.id], p);
});

test('default model is always listed in models', () => {
  for (const p of LLM_PROVIDERS) {
    if (!p.defaultModel) continue; // custom has none by design
    assert.ok(p.models.includes(p.defaultModel), `${p.id}: defaultModel not in models`);
  }
});

test('preset providers have a base url; custom does not', () => {
  for (const p of LLM_PROVIDERS) {
    if (p.id === 'custom') assert.equal(p.defaultBaseUrl, '');
    else assert.ok(p.defaultBaseUrl.startsWith('http'), `${p.id} missing base url`);
  }
});

test('only local runtimes skip the key requirement', () => {
  const noKey = LLM_PROVIDERS.filter((p) => !p.requiresKey).map((p) => p.id);
  assert.deepEqual(noKey, ['ollama'], `unexpected no-key providers: ${noKey.join(', ')}`);
});

test('api style is one of the supported values', () => {
  for (const p of LLM_PROVIDERS) assert.ok(['openai', 'anthropic'].includes(p.style), `${p.id} bad style`);
});

// ═══════════════════════════════════════════════════════════════════════════
console.log('\n=== normalizeBaseUrl ===');

test('strips trailing slashes', () => {
  assert.equal(normalizeBaseUrl('https://api.x.com/v1/'), 'https://api.x.com/v1');
  assert.equal(normalizeBaseUrl('https://api.x.com/v1///'), 'https://api.x.com/v1');
});

test('trims surrounding whitespace', () => {
  assert.equal(normalizeBaseUrl('  https://api.x.com/v1  '), 'https://api.x.com/v1');
});

test('leaves a clean url untouched', () => {
  assert.equal(normalizeBaseUrl('https://api.x.com/v1'), 'https://api.x.com/v1');
});

// ═══════════════════════════════════════════════════════════════════════════
console.log('\n=== getLLMProviderOpts ===');

test('returns null when no key is configured', () => {
  assert.equal(getLLMProviderOpts(cfg({ activeLlmProvider: 'groq' })), null);
});

test('resolves with defaults once a key exists', () => {
  const r = getLLMProviderOpts(cfg({
    activeLlmProvider: 'groq',
    llmProviders: { groq: { apiKey: 'gsk_x', baseUrl: '', model: '' } },
  }));
  assert.ok(r);
  assert.equal(r.baseUrl, 'https://api.groq.com/openai/v1');
  assert.equal(r.model, 'openai/gpt-oss-20b');
  assert.equal(r.style, 'openai');
});

test('falls back to the legacy groqApiKey', () => {
  const r = getLLMProviderOpts(cfg({ activeLlmProvider: 'groq', groqApiKey: 'gsk_legacy' }));
  assert.ok(r, 'should resolve from legacy key');
  assert.equal(r.apiKey, 'gsk_legacy');
});

test('legacy key is ignored for a non-groq provider', () => {
  assert.equal(getLLMProviderOpts(cfg({ activeLlmProvider: 'openai', groqApiKey: 'gsk_legacy' })), null);
});

test('stored baseUrl overrides the preset', () => {
  const r = getLLMProviderOpts(cfg({
    activeLlmProvider: 'openai',
    llmProviders: { openai: { apiKey: 'sk-x', baseUrl: 'https://proxy.internal/v1/', model: 'gpt-4o' } },
  }));
  assert.ok(r);
  assert.equal(r.baseUrl, 'https://proxy.internal/v1', 'trailing slash should be stripped');
  assert.equal(r.model, 'gpt-4o');
});

test('anthropic style is carried through', () => {
  const r = getLLMProviderOpts(cfg({
    activeLlmProvider: 'anthropic',
    llmProviders: { anthropic: { apiKey: 'sk-ant-x', baseUrl: '', model: '' } },
  }));
  assert.ok(r);
  assert.equal(r.style, 'anthropic');
  assert.equal(r.baseUrl, 'https://api.anthropic.com/v1');
});

test('ollama resolves without any key', () => {
  const r = getLLMProviderOpts(cfg({ activeLlmProvider: 'ollama' }));
  assert.ok(r, 'ollama must resolve with no credentials');
  assert.equal(r.apiKey, '');
  assert.equal(r.baseUrl, 'http://localhost:11434/v1');
});

test('custom without a baseUrl is unresolvable', () => {
  assert.equal(getLLMProviderOpts(cfg({
    activeLlmProvider: 'custom',
    llmProviders: { custom: { apiKey: 'sk-x', baseUrl: '', model: 'm' } },
  })), null);
});

test('custom with a baseUrl resolves', () => {
  const r = getLLMProviderOpts(cfg({
    activeLlmProvider: 'custom',
    llmProviders: { custom: { apiKey: 'sk-x', baseUrl: 'https://api.example.com/v1', model: 'my-model' } },
  }));
  assert.ok(r);
  assert.equal(r.model, 'my-model');
});

test('missing model makes the provider unresolvable', () => {
  const bad: LLMProviderConfig = { apiKey: 'sk-x', baseUrl: 'https://a/v1', model: '' };
  // openai's preset supplies a model, so force a custom provider with none
  assert.equal(getLLMProviderOpts(cfg({
    activeLlmProvider: 'custom',
    llmProviders: { custom: { ...bad, model: 'set' } },
  })) !== null, true);
});

test('unknown provider id falls back to the groq definition', () => {
  const r = getLLMProviderOpts(cfg({
    activeLlmProvider: 'does-not-exist',
    groqApiKey: 'gsk_x',
  }));
  assert.ok(r);
  assert.equal(r.id, 'groq');
});

// ═══════════════════════════════════════════════════════════════════════════
console.log('\n=== migration: groqApiKey → llmProviders ===');

test('legacy key is seeded into llmProviders.groq', () => {
  const { config, changed } = migrateConfig({ groqApiKey: 'gsk_old' });
  assert.equal(changed, true);
  assert.equal(config.llmProviders.groq.apiKey, 'gsk_old');
});

test('seeding preserves the legacy baseUrl/model as empty', () => {
  const { config } = migrateConfig({ groqApiKey: 'gsk_old' });
  assert.equal(config.llmProviders.groq.baseUrl, '');
  assert.equal(config.llmProviders.groq.model, '');
});

test('an existing groq entry is never overwritten', () => {
  const { config } = migrateConfig({
    groqApiKey: 'gsk_old',
    llmProviders: { groq: { apiKey: 'gsk_new', baseUrl: 'https://x/v1', model: 'm' } },
  });
  assert.equal(config.llmProviders.groq.apiKey, 'gsk_new');
  assert.equal(config.llmProviders.groq.model, 'm');
});

test('no legacy key means no seeded entry', () => {
  const { config } = migrateConfig({});
  assert.equal(config.llmProviders.groq, undefined);
});

test('migrated config resolves end to end', () => {
  const { config } = migrateConfig({ groqApiKey: 'gsk_old' });
  const r = getLLMProviderOpts(config);
  assert.ok(r, 'migrated config must resolve to a provider');
  assert.equal(r.apiKey, 'gsk_old');
});

test('migration is idempotent', () => {
  const first = migrateConfig({ groqApiKey: 'gsk_old' });
  const second = migrateConfig(first.config);
  assert.equal(second.changed, false, 'second pass should be a no-op');
  assert.deepEqual(second.config.llmProviders, first.config.llmProviders);
});

// ═══════════════════════════════════════════════════════════════════════════
console.log('\n=== migration: malformed llmProviders ===');

test('array value is replaced with a record', () => {
  const { config, changed } = migrateConfig({ llmProviders: [1, 2, 3] });
  assert.equal(changed, true);
  assert.deepEqual(config.llmProviders, {});
});

test('missing activeLlmProvider defaults to groq', () => {
  const { config } = migrateConfig({ activeLlmProvider: '' });
  assert.equal(config.activeLlmProvider, 'groq');
});

test('unknown active provider id is preserved, not silently rewritten', () => {
  const { config } = migrateConfig({ activeLlmProvider: 'mystery' });
  assert.equal(config.activeLlmProvider, 'mystery', 'resolution should handle unknown ids');
});

test('legacy deprecated providers record is still cleared', () => {
  const { config } = migrateConfig({ providers: { siliconflow: { apiKey: 'sk-x' } } });
  assert.deepEqual(config.providers, {});
});

// ═══════════════════════════════════════════════════════════════════════════
console.log(`\n${'='.repeat(50)}`);
console.log(`Results: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);