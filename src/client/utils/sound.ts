type SoundName = 'lift' | 'lock' | 'clack' | 'clear' | 'deadlock' | 'victory';

class SoundSynth {
  private context: AudioContext | undefined;
  private muted = false;
  private lastClackAt = Number.NEGATIVE_INFINITY;

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  playClack(): void {
    if (this.muted) return;
    const now = typeof performance === 'undefined' ? Date.now() : performance.now();
    if (now - this.lastClackAt < 80) return;
    this.lastClackAt = now;
    this.play('clack');
  }

  play(name: SoundName): void {
    if (this.muted || typeof window === 'undefined' || !window.AudioContext) return;
    this.context ??= new window.AudioContext();
    const audio = this.context;
    if (audio.state === 'suspended') void audio.resume();
    const tones: Record<SoundName, number[]> = {
      lift: [920], lock: [520, 760], clack: [180, 130], clear: [660, 880, 1180],
      deadlock: [180, 145], victory: [523, 659, 784, 1047],
    };
    const duration = name === 'victory' ? 0.24 : name === 'clack' ? 0.1 : 0.08;
    tones[name].forEach((frequency, index) => {
      const start = audio.currentTime + index * (name === 'victory' ? 0.1 : 0.035);
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = name === 'clack' || name === 'deadlock' ? 'triangle' : 'sine';
      oscillator.frequency.setValueAtTime(frequency, start);
      if (name === 'lift') oscillator.frequency.exponentialRampToValueAtTime(frequency * 1.35, start + duration);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(name === 'clack' ? 0.16 : 0.09, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      oscillator.connect(gain);
      gain.connect(audio.destination);
      oscillator.start(start);
      oscillator.stop(start + duration + 0.01);
    });
  }
}

export const sound = new SoundSynth();
