type SoundName = 'lift' | 'lock' | 'clack' | 'clear' | 'deadlock' | 'victory';

class SoundSynth {
  private context: AudioContext | undefined;
  private muted = false;
  private lastClackAt = Number.NEGATIVE_INFINITY;
  private musicGain: GainNode | undefined;
  private musicTimer: number | undefined;
  private musicStep = 0;
  private musicOscillators: OscillatorNode[] = [];

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.musicGain && this.context) {
      this.musicGain.gain.setTargetAtTime(muted ? 0 : 0.28, this.context.currentTime, 0.08);
    }
    if (!muted) this.startBackgroundMusic();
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
    this.startBackgroundMusic();
    const tones: Record<SoundName, number[]> = {
      lift: [780, 1040], lock: [520, 760], clack: [180, 130], clear: [660, 880, 1180],
      deadlock: [180, 145], victory: [523, 659, 784, 1047],
    };
    const duration = name === 'victory' ? 0.24 : name === 'clack' ? 0.1 : 0.08;
    tones[name].forEach((frequency, index) => {
      const start = audio.currentTime + index * (name === 'victory' ? 0.1 : name === 'lift' ? 0.055 : 0.035);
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

  private startBackgroundMusic(): void {
    if (this.muted || typeof window === 'undefined' || !window.AudioContext || this.musicTimer !== undefined) return;
    this.context ??= new window.AudioContext();
    const audio = this.context;
    if (audio.state === 'suspended') void audio.resume();

    const musicGain = audio.createGain();
    musicGain.gain.value = 0.28;
    musicGain.connect(audio.destination);
    this.musicGain = musicGain;

    // A barely-there warm workshop hum under the plucked notes.
    for (const [frequency, volume] of [[130.81, 0.022], [196, 0.012]] as const) {
      const oscillator = audio.createOscillator();
      const voiceGain = audio.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      voiceGain.gain.value = volume;
      oscillator.connect(voiceGain);
      voiceGain.connect(musicGain);
      oscillator.start();
      this.musicOscillators.push(oscillator);
    }

    const notes = [523.25, 659.25, 783.99, 659.25, 587.33, 783.99, 659.25, 493.88];
    const playPluck = () => {
      if (this.muted || !this.context || !this.musicGain) return;
      const noteAudio = this.context;
      const start = noteAudio.currentTime + 0.02;
      const frequency = notes[this.musicStep % notes.length] ?? 659.25;
      this.musicStep += 1;
      const oscillator = noteAudio.createOscillator();
      const envelope = noteAudio.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, start);
      envelope.gain.setValueAtTime(0.0001, start);
      envelope.gain.exponentialRampToValueAtTime(0.035, start + 0.014);
      envelope.gain.exponentialRampToValueAtTime(0.0001, start + 0.72);
      oscillator.connect(envelope);
      envelope.connect(this.musicGain);
      oscillator.start(start);
      oscillator.stop(start + 0.74);
    };

    playPluck();
    this.musicTimer = window.setInterval(playPluck, 940);
  }
}

export const sound = new SoundSynth();
