import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, type AppConfig, type HistoryItem, type KnowledgeNode } from '../src/types/config';
import { useConfigStore } from '../src/stores/configStore';

const storage = new Map<string, string>([['rivertide-chat-messages', '[{"content":"private"}]']]);
Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  },
});

const historyItem: HistoryItem = {
  id: 'history-1',
  timestamp: Date.now(),
  rawText: 'private transcript',
  processedText: 'private transcript',
  durationMs: 1000,
  wordCount: 2,
  audioPath: '/private/audio.wav',
};
const knowledgeNode: KnowledgeNode = {
  id: 'knowledge-1',
  label: 'Private',
  content: 'Private note',
  category: 'general',
  source: 'manual',
  createdAt: Date.now(),
  updatedAt: Date.now(),
};

useConfigStore.setState({
  config: {
    ...DEFAULT_CONFIG,
    groqApiKey: 'preserve-settings',
    history: [historyItem],
    analytics: [{} as AppConfig['analytics'][number]],
    speechAnalyses: [{} as AppConfig['speechAnalyses'][number]],
    personalDictionary: [{ word: 'PrivateTerm', source: 'manual' }],
    knowledgeGraph: [knowledgeNode],
  },
});

async function main() {
  await useConfigStore.getState().clearAllPersonalData();
  const { config } = useConfigStore.getState();
  assert.deepEqual(config.history, []);
  assert.deepEqual(config.analytics, []);
  assert.deepEqual(config.speechAnalyses, []);
  assert.deepEqual(config.personalDictionary, []);
  assert.deepEqual(config.knowledgeGraph, []);
  assert.equal(config.groqApiKey, 'preserve-settings');
  assert.equal(storage.has('rivertide-chat-messages'), false);
  console.log('Clear personal data tests passed.');
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
