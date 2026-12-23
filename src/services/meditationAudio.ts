import audioSrc from '../assets/Tranquility.mp3';

const audio = new Audio(audioSrc);
audio.loop = true;
audio.preload = 'auto';

type Snapshot = { active: boolean; playing: boolean; volume: number; elapsedSeconds: number };
let snapshot: Snapshot = { active: false, playing: false, volume: 0.3, elapsedSeconds: 0 };
const listeners = new Set<() => void>();
let timerId: number | null = null;

function publish() {
  snapshot = { ...snapshot, playing: !audio.paused, volume: audio.volume };
  listeners.forEach((listener) => listener());
}

function stopTimer() {
  if (timerId !== null) {
    window.clearInterval(timerId);
    timerId = null;
  }
}

function syncTimer() {
  if (!audio.paused && timerId === null) {
    timerId = window.setInterval(() => {
      snapshot = { ...snapshot, elapsedSeconds: snapshot.elapsedSeconds + 1 };
      listeners.forEach((listener) => listener());
    }, 1000);
  } else if (audio.paused) {
    stopTimer();
  }
}

audio.addEventListener('play', () => {
  syncTimer();
  publish();
});
audio.addEventListener('pause', () => {
  syncTimer();
  publish();
});
audio.addEventListener('ended', () => {
  syncTimer();
  publish();
});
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
    try {
      await audio.play();
    } catch (error) {
      console.warn('[Meditation] Audio playback was blocked:', error);
    }
    syncTimer();
    publish();
  },
  pause() {
    audio.pause();
    syncTimer();
    publish();
  },
  stopAndDismiss() {
    audio.pause();
    audio.currentTime = 0;
    stopTimer();
    snapshot = { ...snapshot, active: false, playing: false, elapsedSeconds: 0 };
    publish();
  },
  toggle() {
    return audio.paused ? this.play() : this.pause();
  },
  setVolume(volume: number) {
    audio.volume = Math.min(1, Math.max(0, volume));
    publish();
  },
};
