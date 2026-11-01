import assert from 'node:assert/strict';
import { analyzeAudioDynamics } from '../src/utils/audioDynamics';

function makeWav(segmentMs: { duration: number; active: boolean }[]): ArrayBuffer {
  const sampleRate = 16_000;
  const samples = segmentMs.flatMap(({ duration, active }) => {
    const count = sampleRate * duration / 1000;
    return Array.from({ length: count }, (_, index) =>
      active ? Math.round(Math.sin(index / 8) * 8_000) : 0,
    );
  });
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeTag = (offset: number, tag: string) => {
    for (let index = 0; index < tag.length; index++) view.setUint8(offset + index, tag.charCodeAt(index));
  };
  writeTag(0, 'RIFF');
  view.setUint32(4, buffer.byteLength - 8, true);
  writeTag(8, 'WAVE');
  writeTag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeTag(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) => view.setInt16(44 + index * 2, sample, true));
  return buffer;
}

const dynamics = analyzeAudioDynamics(makeWav([
  { duration: 400, active: true },
  { duration: 600, active: false },
  { duration: 400, active: true },
]));
assert.ok(dynamics);
assert.equal(dynamics.pauseCount, 1);
assert.equal(dynamics.averagePauseDurationSec, 0.6);
assert.equal(dynamics.speechActivityPercent, 57);
assert.equal(analyzeAudioDynamics(new ArrayBuffer(12)), null);
console.log('Audio dynamics tests passed.');
