import { useState, useRef, useCallback, useEffect } from 'react';
import { AudioRecorder } from '../services/audioRecorder';
import { runPipeline } from '../services/pipeline';
import { useConfigStore } from '../stores/configStore';
import { HistoryItem } from '../types/config';
import { analyzeAudioDynamics } from '../utils/audioDynamics';
import { countWords } from '../utils/wordCount';
import { errMsg } from '../utils/errMsg';

/** Detect silence in a 16-bit PCM WAV buffer. Returns true if RMS is below threshold. */
function isSilentWav(buf: ArrayBuffer, threshold = 0.008): boolean {
  const len = buf.byteLength;
  if (len <= 44) return true;
  const view = new DataView(buf);
  const numSamples = (len - 44) / 2;
  if (numSamples < 50) return true;
  let sumSq = 0;
  for (let i = 0; i < numSamples; i++) {
    const sample = view.getInt16(44 + i * 2, true) / 32768;
    sumSq += sample * sample;
  }
  return Math.sqrt(sumSq / numSamples) < threshold;
}

function playBeep(freq: number, duration: number, volume = 0.25) {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + duration);
    // Close AudioContext when done — fallback timeout prevents leak if onended doesn't fire
    const close = () => { ctx.close().catch(() => {}); };
    osc.onended = close;
    setTimeout(close, (duration + 0.5) * 1000);
  } catch {}
}

export interface RecorderState {
  status: 'idle' | 'recording' | 'processing';
  duration: number;
  audioLevel: number;
  rawText: string;
  processedText: string;
  error: string | null;
  outputFailed: boolean;
  streamingText: string;
  pipelinePhase: string | null; // 'stt-streaming' | 'stt' | 'llm' | 'done' | null
}

export function useRecorder() {
  const config = useConfigStore((s) => s.config);
  const addHistoryItem = useConfigStore((s) => s.addHistoryItem);
  const updateHistoryItem = useConfigStore((s) => s.updateHistoryItem);
  const configRef = useRef(config);
  configRef.current = config;

  const [state, setState] = useState<RecorderState>({
    status: 'idle',
    duration: 0,
    audioLevel: 0,
    rawText: '',
    processedText: '',
    error: null,
    outputFailed: false,
    streamingText: '',
    pipelinePhase: null,
  });

  const recorderRef = useRef<AudioRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const maxTimerRef = useRef<number | null>(null);
  const startTimeRef = useRef(0);
  const generationRef = useRef(0);
  const stopRecordingRef = useRef<() => void>(() => {});
  const isStreamingRef = useRef(false);

  const startRecording = useCallback(async () => {
    try {
      // Defensive cleanup: if a previous recorder is still lingering, stop it
      if (recorderRef.current) {
        try { recorderRef.current.stop().catch(() => {}); } catch {}
        recorderRef.current = null;
      }
      setState((s) => ({ ...s, error: null, rawText: '', processedText: '', outputFailed: false, status: 'recording', duration: 0, streamingText: '', pipelinePhase: null }));
      isStreamingRef.current = false;

      // Pre-flight: check microphone permission in Electron
      if (window.electronAPI) {
        const status = await window.electronAPI.checkMicPermission();
        if (status === 'denied' || status === 'restricted') {
          setState((s) => ({ ...s, status: 'idle', error: 'Microphone access denied. Please grant microphone permission in System Settings.' }));
          return;
        }
        if (status === 'not-determined') {
          const granted = await window.electronAPI.requestMicPermission();
          if (!granted) {
            setState((s) => ({ ...s, status: 'idle', error: 'Microphone permission is required for voice dictation.' }));
            return;
          }
        }
      }

      // Local Whisper is batch-only — no streaming
      let useStreaming = false;
      let sttSampleRate = 24000;
      const currentCfg = configRef.current;
      isStreamingRef.current = useStreaming;
      if (useStreaming) {
        setState((s) => ({ ...s, pipelinePhase: 'stt-streaming' }));
      }

      const recorder = new AudioRecorder();
      recorderRef.current = recorder;

      await recorder.start(
        (level) => setState((s) => ({ ...s, audioLevel: level })),
        undefined,
        sttSampleRate,
        configRef.current.selectedMicrophoneId || undefined,
      );

      if (configRef.current.soundEnabled) playBeep(880, 0.12);
      startTimeRef.current = Date.now();
      timerRef.current = window.setInterval(() => {
        setState((s) => ({ ...s, duration: (Date.now() - startTimeRef.current) / 1000 }));
      }, 100);
      // Auto-stop after 10 minutes
      maxTimerRef.current = window.setTimeout(() => {
        maxTimerRef.current = null;
        stopRecordingRef.current();
      }, 600000);
    } catch (e) {
      setState((s) => ({ ...s, status: 'idle', error: `Microphone error: ${errMsg(e)}` }));
    }
  }, []);

  const stopRecording = useCallback(async () => {
    // Capture recorder locally — prevents a concurrent startRecording() from
    // creating a new recorder that we then accidentally null out after await
    const recorder = recorderRef.current;
    if (!recorder) return;
    recorderRef.current = null; // release ref immediately so startRecording can proceed

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (maxTimerRef.current) {
      clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }

    const durationMs = Date.now() - startTimeRef.current;
    const gen = generationRef.current;
    if (configRef.current.soundEnabled) playBeep(520, 0.15);
    setState((s) => ({ ...s, status: 'processing', audioLevel: 0 }));

    let audioPath: string | undefined;
    try {
      const audioBuffer = await recorder.stop();
      const isStale = generationRef.current !== gen;

      // Check if audio is silence — skip pipeline entirely
      if (isSilentWav(audioBuffer)) {
        if (!isStale) setState((s) => ({ ...s, status: 'idle', error: 'Empty recording' }));
        addHistoryItem({
          id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          timestamp: Date.now(), rawText: '', processedText: '',
          durationMs, wordCount: 0, audioPath, error: 'Empty recording',
        });
        return;
      }

      if (window.electronAPI && configRef.current.historyEnabled) {
        try {
          const audioBytes = new Uint8Array(audioBuffer);
          // Use Blob + FileReader for safe base64 encoding (no stack overflow on large audio)
          const b64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              const dataUrl = reader.result as string;
              resolve(dataUrl.split(',')[1] || '');
            };
            reader.onerror = reject;
            reader.readAsDataURL(new Blob([audioBytes], { type: 'audio/wav' }));
          });
          const filename = `audio-${Date.now()}.wav`;
          audioPath = await window.electronAPI.saveMedia(filename, b64);
        } catch (e) {
          console.error('Failed to save audio:', e);
          // Continue without audioPath — pipeline still runs
        }
      }

      // Run pipeline + get context in parallel.
      // getLastContext has 10s timeout to prevent permanent hang if osascript stalls.
      const contextWithTimeout = window.electronAPI
        ? Promise.race([
            window.electronAPI.getLastContext(),
            new Promise<Record<string, any>>((resolve) => setTimeout(() => resolve({}), 10000)),
          ])
        : Promise.resolve({} as Record<string, any>);

      const [result, context] = await Promise.all([
        runPipeline(audioBuffer, configRef.current),
        contextWithTimeout,
      ]);

      // Save screenshot to file if present
      let screenshotPath: string | undefined;
      if (window.electronAPI && context.screenshotDataUrl) {
        const match = context.screenshotDataUrl.match(/base64,(.+)/);
        if (match) {
          const fname = `screenshot-${Date.now()}.jpg`;
          screenshotPath = await window.electronAPI.saveMedia(fname, match[1]);
        }
      }

      // Helper to build context object for history
      const buildContext = (full: boolean) => ({
        appName: context.appName,
        windowTitle: context.windowTitle,
        bundleId: context.bundleId,
        url: context.url,
        ...(full ? {
          selectedText: context.selectedText,
          fieldText: context.fieldText,
          fieldRole: context.fieldRole,
          fieldRoleDescription: context.fieldRoleDescription,
          fieldLabel: context.fieldLabel,
          fieldPlaceholder: context.fieldPlaceholder,
          cursorPosition: context.cursorPosition,
          selectionRange: context.selectionRange,
          numberOfCharacters: context.numberOfCharacters,
          insertionLineNumber: context.insertionLineNumber,
          clipboardText: context.clipboardText,
          recentTranscriptions: context.recentTranscriptions,
          screenContext: context.screenContext,
          screenshotPath,
          ocrDurationMs: context.ocrDurationMs,
        } : {}),
        contextL0Enabled: configRef.current.contextL0Enabled,
        contextL1Enabled: configRef.current.contextL1Enabled,
        contextOcrEnabled: configRef.current.contextOcrEnabled,
        systemPrompt: result.systemPrompt,
        sttModel: result.sttModel,
        llmModel: result.llmModel,
        sttDurationMs: result.sttDurationMs,
        llmDurationMs: result.llmDurationMs,
      });

      if (result.success && !result.skipped) {
        const text = result.processedText;

        // Only output text and update UI if this generation is still current
        if (!isStale) {
          let outputSuccess = false;
          if (window.electronAPI) {
            // During onboarding practice the draft is the output target. Pasting
            // at the cursor needs Accessibility, which a new user has not granted.
            let deliveredToPractice = false;
            try {
              deliveredToPractice = await window.electronAPI.deliverPracticeText(text);
            } catch {
              deliveredToPractice = false;
            }

            if (deliveredToPractice) {
              outputSuccess = true;
            } else {
              try {
                const r = await window.electronAPI.typeAtCursor(text);
                outputSuccess = r.success;
              } catch {
                outputSuccess = false;
              }
              if (!outputSuccess) {
                // Paste failed — write to clipboard as fallback (restore already happened immediately)
                await window.electronAPI.writeClipboard(text);
              } else if (configRef.current.alsoWriteClipboard) {
                // Wait for typeAtCursor's 500ms clipboard restore to complete, then write
                setTimeout(() => window.electronAPI?.writeClipboard(text), 600);
              }
            }
          } else {
            try { await navigator.clipboard.writeText(text); } catch {}
          }

          setState((s) => ({
            ...s,
            status: 'idle',
            rawText: result.rawText,
            processedText: result.processedText,
            outputFailed: !outputSuccess,
          }));
        }

        // Always save to history, even if stale
        const wordCount = countWords(result.processedText);
        const item: HistoryItem = {
          id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          timestamp: Date.now(),
          rawText: result.rawText,
          processedText: result.processedText,
          durationMs,
          wordCount,
          audioPath,
          audioDynamics: analyzeAudioDynamics(audioBuffer) ?? undefined,
          sourceApp: context.appName,
          windowTitle: context.windowTitle,
          context: buildContext(true),
        };
        addHistoryItem(item);
        if (window.electronAPI?.analyzeSpeech && configRef.current.historyEnabled && configRef.current.speechAnalysisEnabled) {
          void window.electronAPI.analyzeSpeech({
            rawText: item.rawText,
            processedText: item.processedText,
            durationMs: item.durationMs,
          }).then((analysisResult) => {
            if (!analysisResult.success) {
              console.error('[Recorder] speech analysis failed:', analysisResult.error);
              return;
            }
            if (!analysisResult.data) return;
            updateHistoryItem(item.id, { analysis: analysisResult.data });
          }).catch((error) => {
            console.error('[Recorder] speech analysis request failed:', error);
          });
        }

      } else if (result.skipped) {
        if (!isStale) {
          setState((s) => ({ ...s, status: 'idle', error: 'Empty recording' }));
        }
        // Save skipped to history
        const skipItem: HistoryItem = {
          id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          timestamp: Date.now(),
          rawText: '',
          processedText: '',
          durationMs,
          wordCount: 0,
          audioPath,
          error: 'Empty recording',
          sourceApp: context.appName,
          windowTitle: context.windowTitle,
          context: buildContext(false),
        };
        addHistoryItem(skipItem);
      } else {
        const errorMsg = result.error || 'Processing failed';
        if (!isStale) {
          setState((s) => ({ ...s, status: 'idle', error: errorMsg }));
        }
        // Always save failed to history
        const failItem: HistoryItem = {
          id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          timestamp: Date.now(),
          rawText: result.rawText || '',
          processedText: '',
          durationMs,
          wordCount: 0,
          audioPath,
          error: errorMsg,
          sourceApp: context.appName,
          windowTitle: context.windowTitle,
          context: buildContext(false),
        };
        addHistoryItem(failItem);
      }
    } catch (e) {
      if (generationRef.current !== gen) return;
      const errorMsg = errMsg(e);
      setState((s) => ({ ...s, status: 'idle', error: errorMsg }));
      // Save error to history (matches the result.success===false path)
      const errorItem: HistoryItem = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        timestamp: Date.now(),
        rawText: '',
        processedText: '',
        durationMs,
        wordCount: 0,
        audioPath,
        error: errorMsg,
      };
      addHistoryItem(errorItem);
    }
  }, [addHistoryItem, updateHistoryItem]);

  stopRecordingRef.current = stopRecording;

  const cancelRecording = useCallback(() => {
    // Bump generation so any in-flight pipeline result is discarded
    generationRef.current++;
    // Stop timers
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (maxTimerRef.current) {
      clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }
    // Reset main process state (isRecording, system audio) and close any realtime session.
    // Must always call — even in batch mode — to ensure state.isRecording is reset.
    isStreamingRef.current = false;
    // Stop recorder without processing the audio
    if (recorderRef.current) {
      try { recorderRef.current.stop().catch(() => {}); } catch {}
      recorderRef.current = null;
    }
    setState({ status: 'idle', duration: 0, audioLevel: 0, rawText: '', processedText: '', error: null, outputFailed: false, streamingText: '', pipelinePhase: null });
  }, []);

  const toggleRecording = useCallback(async () => {
    if (state.status === 'recording') {
      await stopRecording();
    } else {
      // Works from both 'idle' and 'processing' — if processing, bump
      // generation so the stale pipeline result gets discarded
      if (state.status === 'processing') {
        generationRef.current++;
      }
      await startRecording();
    }
  }, [state.status, startRecording, stopRecording]);

  // Listen for streaming STT deltas and pipeline phase changes
  useEffect(() => {
    if (!window.electronAPI) return;
    const cleanups = [
      window.electronAPI.onSttDelta((data) => {
        setState((s) => ({ ...s, streamingText: data.accumulated }));
      }),
      window.electronAPI.onPipelinePhase((phase) => {
        setState((s) => ({ ...s, pipelinePhase: phase }));
      }),
    ];
    return () => cleanups.forEach((c) => c());
  }, []);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (maxTimerRef.current) clearTimeout(maxTimerRef.current);
    };
  }, []);

  return { ...state, startRecording, stopRecording, toggleRecording, cancelRecording };
}
