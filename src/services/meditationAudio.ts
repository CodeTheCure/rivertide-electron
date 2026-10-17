import audioSrc from '../assets/Tranquility.mp3';

const audio = new Audio(audioSrc);
audio.loop = true;
audio.preload = 'auto';

type Snapshot = { active: boolean; playing: boolean; volume: number };
let snapshot: Snapshot = { active: false, playing: false, volume: 0.3 };
const listeners = new Set<() => void>();

function publish() {
  snapshot = { ...snapshot, playing: !audio.paused, volume: audio.volume };
  listeners.forEach((listener) => listener());
}

audio.addEventListener('play', publish);
audio.addEventListener('pause', publish);
audio.addEventListener('ended', publish);
audio.volume = snapshot.volume;

export const meditationAudio = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot: () => snapshot,
  async play() {
    snapshot = { ...snapshot, active: true };
    publish();
    try { await audio.play(); } catch (error) { console.warn('[Meditation] Audio playback was blocked:', error); }
    publish();
  },
  pause() { audio.pause(); publish(); },
  stopAndDismiss() {
    audio.pause();
    audio.currentTime = 0;
    snapshot = { ...snapshot, active: false, playing: false };
    publish();
  },
  toggle() { return audio.paused ? this.play() : this.pause(); },
  setVolume(volume: number) { audio.volume = Math.min(1, Math.max(0, volume)); publish(); },
};
