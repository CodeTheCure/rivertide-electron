export interface AudioDynamics {
  speechActivityPercent: number;
  pauseCount: number;
  averagePauseDurationSec: number;
}

const FRAME_DURATION_MS = 20;
const MIN_PAUSE_MS = 300;
const MIN_ACTIVITY_RMS = 0.008;

/** Estimates voice activity and pauses from the mono 16-bit PCM WAV used by dictation. */
export function analyzeAudioDynamics(wav: ArrayBuffer): AudioDynamics | null {
  if (wav.byteLength < 44) return null;

  const view = new DataView(wav);
  const readTag = (offset: number) => String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
  if (readTag(0) !== 'RIFF' || readTag(8) !== 'WAVE') return null;

  let offset = 12;
  let sampleRate = 0;
  let channels = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataLength = 0;

  while (offset + 8 <= wav.byteLength) {
    const tag = readTag(offset);
    const length = view.getUint32(offset + 4, true);
    const bodyOffset = offset + 8;
    if (bodyOffset + length > wav.byteLength) return null;

    if (tag === 'fmt ' && length >= 16) {
      const format = view.getUint16(bodyOffset, true);
      channels = view.getUint16(bodyOffset + 2, true);
      sampleRate = view.getUint32(bodyOffset + 4, true);
      bitsPerSample = view.getUint16(bodyOffset + 14, true);
      if (format !== 1) return null;
    } else if (tag === 'data') {
      dataOffset = bodyOffset;
      dataLength = length;
    }

    offset = bodyOffset + length + (length % 2);
  }

  if (dataOffset < 0 || !sampleRate || !channels || bitsPerSample !== 16) return null;
  const bytesPerFrame = channels * 2;
  const totalFrames = Math.floor(dataLength / bytesPerFrame);
  if (!totalFrames) return null;

  const framesPerWindow = Math.max(1, Math.round(sampleRate * FRAME_DURATION_MS / 1000));
  const levels: number[] = [];
  let peakRms = 0;
  for (let start = 0; start < totalFrames; start += framesPerWindow) {
    const end = Math.min(totalFrames, start + framesPerWindow);
    let sumSquares = 0;
    let count = 0;
    for (let frame = start; frame < end; frame++) {
      for (let channel = 0; channel < channels; channel++) {
        const sample = view.getInt16(dataOffset + (frame * channels + channel) * 2, true) / 32768;
        sumSquares += sample * sample;
        count++;
      }
    }
    const rms = Math.sqrt(sumSquares / count);
    levels.push(rms);
    peakRms = Math.max(peakRms, rms);
  }

  const activityThreshold = Math.max(MIN_ACTIVITY_RMS, peakRms * 0.12);
  let activeWindows = 0;
  let currentPauseWindows = 0;
  let pauseCount = 0;
  let pauseDurationTotalMs = 0;
  let seenActivity = false;

  for (let index = 0; index < levels.length; index++) {
    if (levels[index] >= activityThreshold) {
      activeWindows++;
      if (seenActivity && currentPauseWindows * FRAME_DURATION_MS >= MIN_PAUSE_MS) {
        pauseCount++;
        pauseDurationTotalMs += currentPauseWindows * FRAME_DURATION_MS;
      }
      currentPauseWindows = 0;
      seenActivity = true;
    } else if (seenActivity) {
      currentPauseWindows++;
    }
  }

  return {
    speechActivityPercent: Math.round(activeWindows / levels.length * 100),
    pauseCount,
    averagePauseDurationSec: pauseCount
      ? Math.round(pauseDurationTotalMs / pauseCount / 100) / 10
      : 0,
  };
}
