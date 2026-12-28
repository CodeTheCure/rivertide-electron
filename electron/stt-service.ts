/**
 * Speech-to-Text service — local Whisper only.
 * Delegates all transcription to the WhisperService in the main process.
 */

import { app } from 'electron';
import type { AppConfig } from '../src/types/config';
import { buildSpeechPrompt, fixNearMisses } from './cancer-words';
import { WhisperService } from './whisper-service';

export class STTService {
  private whisper: WhisperService;

  constructor() {
    this.whisper = new WhisperService();
  }

  /** Batch transcribe audio via local Whisper, helped by the user's dictionary and known medicine names */
  async transcribe(
    audioBuffer: Buffer,
    config: Pick<AppConfig, 'personalDictionary' | 'uiLanguage'>,
    _options?: { language?: string },
  ): Promise<string> {
    const words = (config.personalDictionary ?? []).map((entry) => entry.word);
    const language = config.uiLanguage && config.uiLanguage !== 'auto' ? config.uiLanguage : app?.getLocale?.() ?? 'en';
    const text = await this.whisper.transcribe(audioBuffer, buildSpeechPrompt(words, language.startsWith('zh')));
    return fixNearMisses(text.replace(/\[BLANK_AUDIO\]/g, '').trim()).text;
  }

  /** Check if model is downloaded */
  supportsStreaming(): boolean {
    return false; // local Whisper is batch-only, no streaming
  }

  /** Create a realtime session — not supported for local Whisper */
  createRealtimeSession(): never {
    throw new Error('Streaming not supported with local Whisper');
  }

  /** Test connection by running a short audio clip */
  async testConnection(): Promise<{ success: boolean; text?: string; error?: string }> {
    return this.whisper.testConnection();
  }

  /** Expose the underlying whisper service for IPC handlers */
  getWhisperService(): WhisperService {
    return this.whisper;
  }
}
