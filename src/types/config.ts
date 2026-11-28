/**
 * Central configuration types for OpenType.
 * All persistent settings flow through this type system.
 */

// === Constants

/** Groq API endpoint (legacy single-provider path) */
export const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';

/** Groq model to use for LLM post-processing */
export const GROQ_MODEL = 'openai/gpt-oss-20b';

// === LLM Providers (bring your own)

/**
 * Request shape the provider speaks.
 * - `openai`    POST {baseUrl}/chat/completions, Authorization: Bearer
 * - `anthropic` POST {baseUrl}/messages, x-api-key + anthropic-version
 */
export type LLMApiStyle = 'openai' | 'anthropic';

export interface LLMProviderDef {
  id: string;
  name: string;
  style: LLMApiStyle;
  /** Base URL WITHOUT a trailing slash and WITHOUT the path suffix */
  defaultBaseUrl: string;
  /** Suggested models; the field stays free-text so any id can be typed */
  models: string[];
  defaultModel: string;
  apiKeyPlaceholder: string;
  /** Providers that need no credentials (local runtimes) */
  requiresKey: boolean;
  docsUrl?: string;
}

/**
 * Data-driven provider table. Adding a provider means adding one entry here —
 * resolution, validation and the settings UI are all generic.
 */
export const LLM_PROVIDERS: LLMProviderDef[] = [
  {
    id: 'groq',
    name: 'Groq',
    style: 'openai',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    models: ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'qwen/qwen3-32b'],
    defaultModel: 'openai/gpt-oss-20b',
    apiKeyPlaceholder: 'gsk_...',
    requiresKey: true,
    docsUrl: 'https://console.groq.com/keys',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    style: 'openai',
    defaultBaseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'o4-mini'],
    defaultModel: 'gpt-4o-mini',
    apiKeyPlaceholder: 'sk-...',
    requiresKey: true,
    docsUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    style: 'anthropic',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    models: ['claude-haiku-4-5-20251001', 'claude-sonnet-4-5-20250929', 'claude-opus-4-5-20251101'],
    defaultModel: 'claude-haiku-4-5-20251001',
    apiKeyPlaceholder: 'sk-ant-...',
    requiresKey: true,
    docsUrl: 'https://console.anthropic.com/settings/keys',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    style: 'openai',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    models: ['anthropic/claude-sonnet-4.5', 'openai/gpt-4o-mini', 'google/gemini-2.0-flash-001', 'meta-llama/llama-3.3-70b-instruct'],
    defaultModel: 'anthropic/claude-sonnet-4.5',
    apiKeyPlaceholder: 'sk-or-...',
    requiresKey: true,
    docsUrl: 'https://openrouter.ai/keys',
  },
  {
    id: 'siliconflow',
    name: 'SiliconFlow',
    style: 'openai',
    defaultBaseUrl: 'https://api.siliconflow.cn/v1',
    models: ['Qwen/Qwen2.5-7B-Instruct', 'deepseek-ai/DeepSeek-V3', 'meta-llama/Llama-3.3-70B-Instruct'],
    defaultModel: 'Qwen/Qwen2.5-7B-Instruct',
    apiKeyPlaceholder: 'sk-...',
    requiresKey: true,
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    style: 'openai',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    defaultModel: 'deepseek-chat',
    apiKeyPlaceholder: 'sk-...',
    requiresKey: true,
    docsUrl: 'https://platform.deepseek.com/api_keys',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    style: 'openai',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    models: ['gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-2.5-pro'],
    defaultModel: 'gemini-2.0-flash',
    apiKeyPlaceholder: 'AIza...',
    requiresKey: true,
    docsUrl: 'https://aistudio.google.com/app/apikey',
  },
  {
    id: 'ollama',
    name: 'Ollama (local)',
    style: 'openai',
    defaultBaseUrl: 'http://localhost:11434/v1',
    models: ['llama3.2', 'qwen2.5', 'mistral'],
    defaultModel: 'llama3.2',
    apiKeyPlaceholder: '',
    requiresKey: false,
  },
  {
    id: 'custom',
    name: 'Custom / OpenAI-compatible',
    style: 'openai',
    defaultBaseUrl: '',
    models: [],
    defaultModel: '',
    apiKeyPlaceholder: 'sk-...',
    requiresKey: true,
  },
];

export const LLM_PROVIDER_MAP: Record<string, LLMProviderDef> = Object.fromEntries(
  LLM_PROVIDERS.map((p) => [p.id, p]),
);

export interface LLMProviderConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
}

export interface ResolvedLLMProvider {
  id: string;
  name: string;
  style: LLMApiStyle;
  baseUrl: string;
  model: string;
  apiKey: string;
}

/** Strip a trailing slash so `${baseUrl}/chat/completions` never doubles up */
export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

/**
 * Resolve the active provider's connection settings.
 * Falls back to the legacy `groqApiKey` when `llmProviders` is still empty,
 * so upgrading users keep working without a manual re-entry.
 */
export function getLLMProviderOpts(config: AppConfig): ResolvedLLMProvider | null {
  const id = config.activeLlmProvider || 'groq';
  const def = LLM_PROVIDER_MAP[id] ?? LLM_PROVIDER_MAP.groq;

  // Key off the resolved def, not the raw id — an unknown id falls back to the
  // Groq definition, so it must also read Groq's stored key.
  const stored = config.llmProviders?.[def.id];
  const apiKey = stored?.apiKey || (def.id === 'groq' ? config.groqApiKey || '' : '');
  const baseUrl = normalizeBaseUrl(stored?.baseUrl || def.defaultBaseUrl);
  const model = stored?.model || def.defaultModel;

  if (!baseUrl) return null;
  if (def.requiresKey && !apiKey) return null;
  if (!model) return null;

  return { id: def.id, name: def.name, style: def.style, baseUrl, model, apiKey };
}

/** Favourite local Whisper model (GGML format) */
export const WHISPER_MODEL = 'ggml-small.bin';
export const WHISPER_MODEL_DISPLAY = 'Whisper Small (GGML)';
export const WHISPER_MODEL_URL =
  'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin';
export const WHISPER_MODEL_SIZE_MB = 465; // approximate, for progress display

// === Tone Rules

export type TonePreset = 'professional' | 'casual' | 'technical' | 'friendly' | 'custom';

export interface ToneRule {
  appPattern: string;       // substring match on active window title / app name
  tone: TonePreset;
  customPrompt?: string;    // only used when tone === 'custom'
}

// === History

export type HistoryRetention = 'forever' | '30d' | '7d' | '24h' | '1h';

export interface HistoryContext {
  // L0: Basic window info (no special permissions)
  appName?: string;
  windowTitle?: string;
  bundleId?: string;           // macOS bundle identifier
  url?: string;                // browser URL if applicable

  // L1: Accessibility data (requires accessibility permission)
  selectedText?: string;       // AXSelectedText
  fieldText?: string;          // AXValue — full content of focused input field
  fieldRole?: string;          // AXRole — TextField, TextArea, WebArea, etc.
  fieldRoleDescription?: string; // AXRoleDescription — \"text field\", \"search field\", \"text area\"
  fieldLabel?: string;           // AXDescription or AXTitle — field's accessible label
  fieldPlaceholder?: string;     // AXPlaceholderValue — \"Type a message...\", \"Search...\"
  cursorPosition?: number;       // cursor position (from AXSelectedTextRange when length=0)
  selectionRange?: { location: number; length: number }; // AXSelectedTextRange
  numberOfCharacters?: number;   // AXNumberOfCharacters — total chars in field
  insertionLineNumber?: number;  // AXInsertionPointLineNumber — cursor line number

  // Clipboard
  clipboardText?: string;      // clipboard content at capture time

  // Recent transcriptions (last few for continuity context)
  recentTranscriptions?: string[];

  // OCR: Screen analysis
  screenContext?: string;      // VLM description of screen content
  screenshotPath?: string;     // file path to saved screenshot
  ocrDurationMs?: number;      // how long OCR took

  // Feature flags at capture time
  contextL0Enabled?: boolean;
  contextL1Enabled?: boolean;
  contextOcrEnabled?: boolean;

  // LLM pipeline
  systemPrompt?: string;       // the system prompt sent to LLM
  sttModel?: string;           // STT model name (local whisper)
  llmModel?: string;           // LLM model name (groq)

  // Pipeline timing
  sttDurationMs?: number;      // how long STT took
  llmDurationMs?: number;      // how long LLM post-processing took
}

// === Speech Analysis

/**
 * Cognitive wellness analytics derived from dictation text.
 *
 * ⚠ NOT a medical diagnosis — for personal tracking only.
 * These metrics are heuristic approximations computed via LLM analysis
 * of transcribed speech patterns. They are not clinically validated.
 */
export interface SpeechAnalysis {
  /** Aggregate wellness score 0–100 (higher = better). NOT a medical diagnosis. */
  overallScore: number;

  /** Fluency: filler words, hesitations, smoothness of delivery (0–100) */
  fluency: number;
  /** Lexical diversity: vocabulary richness, type-token ratio (0–100) */
  lexicalDiversity: number;
  /** Syntactic complexity: sentence structure variety (0–100) */
  syntacticComplexity: number;
  /** Coherence: topic maintenance, logical connectors (0–100) */
  coherence: number;
  /** Clarity: self-corrections, articulation precision (0–100) */
  clarity: number;

  /** Detailed breakdown */
  details: {
    fillerWordCount: number;
    repetitionCount: number;
    selfCorrectionCount: number;
    avgSentenceLength: number;
    uniqueWordRatio: number;     // type-token ratio (0–1)
    speakingWpm: number;         // estimated words per minute
    vocabularyLevel: 'basic' | 'intermediate' | 'advanced';
  };

  /** Trend vs personal baseline */
  trend: {
    direction: 'improving' | 'stable' | 'declining' | 'unknown';
    comparisonToBaseline: number; // percentage points vs personal average
  };

  /** Unix timestamp when analysis was performed */
  analyzedAt: number;

  /**
   * Fixed sentinel – always \"NOT_A_DIAGNOSIS\".
   * Present on every analysis object as a runtime reminder.
   */
  disclaimer: 'NOT_A_DIAGNOSIS';
}

export interface AudioDynamics {
  /** Percentage of 20 ms audio frames above the activity threshold. */
  speechActivityPercent: number;
  /** Count of pauses of at least 300 ms between active speech frames. */
  pauseCount: number;
  /** Average duration in seconds of counted pauses. */
  averagePauseDurationSec: number;
}

export interface HistoryItem {
  id: string;
  timestamp: number;
  rawText: string;
  processedText: string;
  durationMs: number;
  sourceApp?: string;
  windowTitle?: string;
  language?: string;
  wordCount: number;
  audioPath?: string;        // file path to saved WAV audio
  error?: string;            // error message if transcription failed
  context?: HistoryContext;   // full pipeline context for detail view
  analysis?: SpeechAnalysis;  // cognitive wellness analysis (async, may be absent initially)
  audioDynamics?: AudioDynamics;
}

// === Dictionary Entry

export interface DictionaryEntry {
  word: string;
  source: 'manual' | 'auto-llm' | 'auto-diff';
  addedAt?: number;  // Unix timestamp ms
}

// === Knowledge Graph

export interface KnowledgeNode {
  id: string;
  label: string;
  content: string;
  category: string;
  source: 'manual' | 'auto-llm';
  createdAt: number;
  updatedAt: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  provider?: string;
  elapsedMs?: number;
}

// === Full App Config

export interface AppConfig {
  // Speech-to-Text
  localWhisperModelDownloaded: boolean;  // has the local whisper model been downloaded?
  /** @deprecated Will be removed after first migration, only used to track legacy state */
  sttProvider: string;
  /** @deprecated Will be removed after first migration */
  providers: Record<string, { apiKey: string; baseUrl: string; sttModel: string; llmModel: string }>;

  // LLM (multi-provider)
  /** Legacy single Groq key — kept so migration can move it into `llmProviders` */
  groqApiKey: string;
  /** Per-provider credentials and endpoint, keyed by LLMProviderDef.id */
  llmProviders: Record<string, LLMProviderConfig>;
  /** Which provider `llmProviders` entry is currently active */
  activeLlmProvider: string;

  // General
  theme: 'system' | 'dark' | 'light';
  uiLanguage: string;           // 'auto', 'en', 'zh'
  launchOnStartup: boolean;
  inputMode: 'push-to-talk' | 'toggle';
  alsoWriteClipboard: boolean;

  // Hotkey
  globalHotkey: string;
  pushToTalkKey: string;
  pasteLastKey: string;
  commandHotkey: string;        // dedicated keystroke to activate command mode

  // Audio
  selectedMicrophoneId: string;    // '' = default
  soundEnabled: boolean;           // play beep on recording start/stop
  muteSystemAudio: boolean;        // temporarily silence other system audio while recording
  muteSystemAudioDefaultApplied: boolean; // migrate previous releases' enabled-by-default setting once

  // Tone Rules
  toneRules: ToneRule[];
  defaultTone: TonePreset;

  // Privacy
  historyEnabled: boolean;
  historyRetention: HistoryRetention;

  // Advanced
  llmPostProcessing: boolean;    // master switch: enable LLM post-processing of STT output
  autoFormatting: boolean;
  selfCorrectionDetection: boolean;
  fillerWordRemoval: boolean;
  repetitionElimination: boolean;

  // Context Awareness
  contextL0Enabled: boolean;       // L0: active window metadata
  contextL1Enabled: boolean;       // L1: selected text via Accessibility
  contextOcrEnabled: boolean;      // Screen OCR via VLM
  contextOcrModel: string;         // VLM model for OCR (still used by legacy users)

  // Auto-learning
  autoLearnDictionary: boolean;    // auto-add corrected terms to dictionary

  // Knowledge graph auto-extraction
  knowledgeGraphEnabled: boolean;  // auto-extract knowledge graph facts from dictations

  // Onboarding
  onboardingCompleted: boolean;    // has the user completed first-time onboarding?
  onboardingDictationEnabled: boolean; // allow dictation during the final onboarding practice step
  userName: string;                // preferred name, used for greetings

  // Personal dictionary
  personalDictionary: DictionaryEntry[];

  // Knowledge graph
  knowledgeGraph: KnowledgeNode[];

  // History data
  history: HistoryItem[];

  // Speech analytics — opt-out switch for the analysis pipeline
  speechAnalysisEnabled: boolean;

  // Speech analytics — aggregated storage for the analysis dashboard
  analytics: SpeechAnalysis[];

  // Speech analyses — full log of every generated analysis (one per history item)
  speechAnalyses: SpeechAnalysis[];
}

export const DEFAULT_CONFIG: AppConfig = {
  localWhisperModelDownloaded: false,
  sttProvider: 'local',
  providers: {},

  groqApiKey: '',
  llmProviders: {},
  activeLlmProvider: 'groq',

  theme: 'light',
  uiLanguage: 'auto',
  launchOnStartup: false,
  inputMode: 'toggle',
  alsoWriteClipboard: false,

  globalHotkey: 'CommandOrControl+Shift+Space',
  pushToTalkKey: 'CommandOrControl+Shift+R',
  pasteLastKey: 'CommandOrControl+Shift+V',
  commandHotkey: 'CommandOrControl+Shift+C',

  selectedMicrophoneId: '',
  soundEnabled: true,
  muteSystemAudio: false,
  muteSystemAudioDefaultApplied: true,

  toneRules: [
    { appPattern: 'gmail', tone: 'professional' },
    { appPattern: 'outlook', tone: 'professional' },
    { appPattern: 'slack', tone: 'casual' },
    { appPattern: 'discord', tone: 'friendly' },
    { appPattern: 'vscode', tone: 'technical' },
    { appPattern: 'code', tone: 'technical' },
    { appPattern: 'terminal', tone: 'technical' },
    { appPattern: 'wechat', tone: 'casual' },
  ],
  defaultTone: 'professional',

  historyEnabled: true,
  historyRetention: 'forever',

  llmPostProcessing: true,
  autoFormatting: true,
  selfCorrectionDetection: true,
  fillerWordRemoval: true,
  repetitionElimination: true,

  contextL0Enabled: false,
  contextL1Enabled: false,
  contextOcrEnabled: false,
  contextOcrModel: '',

  autoLearnDictionary: true,
  knowledgeGraphEnabled: true,
  onboardingCompleted: false,
  onboardingDictationEnabled: false,
  userName: '',

  personalDictionary: [],

  knowledgeGraph: [],

  history: [],

  // Speech analytics
  speechAnalysisEnabled: true,

  // Speech analytics storage
  analytics: [],
  speechAnalyses: [],
};
