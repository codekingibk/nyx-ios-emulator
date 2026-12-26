import { audioContext } from './AudioBus';
import { useOS } from './store';

/**
 * Original, procedurally generated music. Every track is synthesised live with
 * WebAudio (oscillators + noise) — no samples, no copyrighted audio.
 */

interface TrackDef {
  id: string;
  title: string;
  artist: string;
  album: string;
  bpm: number;
  color: string;
  padWave: OscillatorType;
  leadWave: OscillatorType;
  bassWave: OscillatorType;
  /** 8-bar chord progression as semitone offsets from the key root (A = 57). */
  progression: number[];
  /** Lead pattern per bar: scale degrees (0..7, null = rest), 8 steps per bar. */
  lead: Array<number | null>;
  /** Bass pattern: semitone offset from chord root, null = rest. */
  bass: Array<number | null>;
  scale: number[];
  drums: 'four' | 'lofi' | 'electro' | 'none';
  cutoff: number;
}

const MINOR = [0, 2, 3, 5, 7, 8, 10];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];

const TRACKS: TrackDef[] = [
  {
    id: 'midnight-drive',
    title: 'Midnight Drive',
    artist: 'Nyx Synth Lab',
    album: 'Neon Atlas',
    bpm: 100,
    color: '#6e5bff',
    padWave: 'sawtooth',
    leadWave: 'triangle',
    bassWave: 'sawtooth',
    progression: [0, -4, -7, -9, 0, -4, 3, -2],
    lead: [2, null, 4, 5, null, 4, 2, null],
    bass: [0, null, 0, 0, null, 0, 7, null],
    scale: MINOR,
    drums: 'electro',
    cutoff: 1400,
  },
  {
    id: 'paper-planes',
    title: 'Paper Planes',
    artist: 'Loft Tapes',
    album: 'Slow Rooms',
    bpm: 82,
    color: '#ffb340',
    padWave: 'sine',
    leadWave: 'triangle',
    bassWave: 'sine',
    progression: [0, 5, 3, -2, 0, 5, 7, 5],
    lead: [4, null, 2, null, 3, 4, null, 1],
    bass: [0, null, null, 0, null, 7, null, 0],
    scale: MAJOR,
    drums: 'lofi',
    cutoff: 1000,
  },
  {
    id: 'neon-rain',
    title: 'Neon Rain',
    artist: 'Vector Coast',
    album: 'Glass Weather',
    bpm: 112,
    color: '#ff5e7a',
    padWave: 'sawtooth',
    leadWave: 'square',
    bassWave: 'sawtooth',
    progression: [0, 0, -4, -4, -7, -7, -2, -2],
    lead: [5, 4, 2, 4, 5, null, 7, 5],
    bass: [0, 0, null, 0, 0, 0, 7, 12],
    scale: MINOR,
    drums: 'four',
    cutoff: 1900,
  },
  {
    id: 'low-orbit',
    title: 'Low Orbit',
    artist: 'Nyx Synth Lab',
    album: 'Quiet Machines',
    bpm: 70,
    color: '#64d2ff',
    padWave: 'sine',
    leadWave: 'sine',
    bassWave: 'sine',
    progression: [0, 3, 5, 2, 0, 3, 7, 5],
    lead: [null, 4, null, null, 6, null, 4, null],
    bass: [0, null, null, null, 0, null, null, null],
    scale: DORIAN,
    drums: 'none',
    cutoff: 900,
  },
  {
    id: 'pixel-sunrise',
    title: 'Pixel Sunrise',
    artist: '8-Bit Orchard',
    album: 'Cartridge Days',
    bpm: 124,
    color: '#30d158',
    padWave: 'square',
    leadWave: 'square',
    bassWave: 'triangle',
    progression: [0, 0, 5, 5, 3, 3, 4, 4],
    lead: [0, 2, 4, 2, 5, 4, 2, 0],
    bass: [0, null, 7, null, 0, null, 12, 7],
    scale: MAJOR,
    drums: 'lofi',
    cutoff: 2100,
  },
  {
    id: 'afterglow',
    title: 'Afterglow',
    artist: 'Palm Static',
    album: 'Open Windows',
    bpm: 118,
    color: '#ff9f0a',
    padWave: 'triangle',
    leadWave: 'sawtooth',
    bassWave: 'sawtooth',
    progression: [0, 7, 5, 3, 0, 7, 3, 5],
    lead: [2, null, 5, 4, null, 2, 1, null],
    bass: [0, 0, 0, null, 0, 0, 7, null],
    scale: MINOR,
    drums: 'four',
    cutoff: 1600,
  },
];

export interface TrackMeta {
  id: string;
  title: string;
  artist: string;
  album: string;
  bpm: number;
  duration: number;
  color: string;
}

export interface MusicState {
  playing: boolean;
  index: number;
  /** Loop progress 0..1 */
  progress: number;
  position: number;
  duration: number;
  tracks: TrackMeta[];
}

const STEPS_PER_BAR = 8;
const BARS = 8;
const TOTAL_STEPS = STEPS_PER_BAR * BARS;

function midiToFreq(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12);
}

function trackDuration(t: TrackDef): number {
  return TOTAL_STEPS * (60 / t.bpm / 2);
}

class MusicEngine {
  private defs = TRACKS;
  private index = 0;
  private playing = false;
  private step = 0;
  private nextStepTime = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private listeners = new Set<() => void>();
  private snapshot: MusicState = this.buildSnapshot();

  private buildSnapshot(): MusicState {
    const t = this.defs[this.index];
    const stepDur = 60 / t.bpm / 2;
    const duration = trackDuration(t);
    const pos = (this.step % TOTAL_STEPS) * stepDur;
    return {
      playing: this.playing,
      index: this.index,
      progress: (this.step % TOTAL_STEPS) / TOTAL_STEPS,
      position: pos,
      duration,
      tracks: this.defs.map((d) => ({ id: d.id, title: d.title, artist: d.artist, album: d.album, bpm: d.bpm, duration: trackDuration(d), color: d.color })),
    };
  }

  private emit(): void {
    this.snapshot = this.buildSnapshot();
    for (const cb of this.listeners) {
      try {
        cb();
      } catch {
        /* ignore */
      }
    }
  }

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };

  getState = (): MusicState => this.snapshot;

  private ensureMaster(): AudioContext | null {
    const ctx = audioContext();
    if (!ctx) return null;
    if (!this.master) {
      this.master = ctx.createGain();
      this.master.connect(ctx.destination);
      const len = ctx.sampleRate * 0.4;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;
    }
    const vol = useOS.getState().settings.volume;
    const silent = useOS.getState().settings.silent;
    this.master.gain.value = (silent ? 0.25 : 1) * vol * 0.55;
    return ctx;
  }

  private note(freq: number, t: number, dur: number, wave: OscillatorType, gain: number, cutoffHz: number, attack = 0.012, release = 0.08): void {
    const ctx = audioContext();
    const master = this.master;
    if (!ctx || !master) return;
    try {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = cutoffHz;
      filter.Q.value = 0.8;
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
      g.gain.setValueAtTime(Math.max(0.0002, gain), t + Math.max(attack, dur - release));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(filter);
      filter.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + dur + 0.03);
    } catch {
      /* scheduling error */
    }
  }

  private noise(t: number, dur: number, gain: number, highpass: number): void {
    const ctx = audioContext();
    const master = this.master;
    if (!ctx || !master || !this.noiseBuffer) return;
    try {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const f = ctx.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = highpass;
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f);
      f.connect(g);
      g.connect(master);
      src.start(t);
      src.stop(t + dur + 0.02);
    } catch {
      /* ignore */
    }
  }

  private kick(t: number, gain: number): void {
    const ctx = audioContext();
    const master = this.master;
    if (!ctx || !master) return;
    try {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(140, t);
      osc.frequency.exponentialRampToValueAtTime(42, t + 0.14);
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      osc.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + 0.22);
    } catch {
      /* ignore */
    }
  }

  private scheduleStep(track: TrackDef, step: number, t: number): void {
    const stepDur = 60 / track.bpm / 2;
    const s = step % TOTAL_STEPS;
    const bar = Math.floor(s / STEPS_PER_BAR);
    const inBar = s % STEPS_PER_BAR;
    const root = track.progression[bar];
    const chordRoot = 57 + root; // A3-ish
    const scale = track.scale;

    // Pad: soft chord on the first beat of each bar.
    if (inBar === 0) {
      const third = scale[2];
      const fifth = scale[4];
      for (const [k, off] of [0, third, fifth].entries()) {
        this.note(midiToFreq(chordRoot + off), t, stepDur * STEPS_PER_BAR * 0.95, track.padWave, 0.028 - k * 0.004, track.cutoff * 0.55, 0.25, 0.5);
        this.note(midiToFreq(chordRoot + off + 12), t, stepDur * STEPS_PER_BAR * 0.9, 'sine', 0.014, track.cutoff * 0.6, 0.3, 0.6);
      }
    }

    // Bass
    const bassOff = track.bass[inBar];
    if (bassOff !== null && bassOff !== undefined) {
      this.note(midiToFreq(chordRoot - 24 + bassOff), t, stepDur * 1.7, track.bassWave, 0.11, 520, 0.01, 0.12);
    }

    // Lead
    const leadDeg = track.lead[inBar];
    if (leadDeg !== null && leadDeg !== undefined) {
      const octave = (s % 4 === 0 ? 12 : 12) + (bar % 2 === 1 && s % 2 === 1 ? 12 : 0);
      this.note(midiToFreq(chordRoot + scale[leadDeg % scale.length] + octave), t, stepDur * 0.9, track.leadWave, 0.05, track.cutoff, 0.008, 0.1);
      if (track.leadWave !== 'sine') {
        // gentle echo a 3rd of a beat later
        this.note(midiToFreq(chordRoot + scale[leadDeg % scale.length] + octave), t + stepDur * 1.5, stepDur * 0.8, track.leadWave, 0.018, track.cutoff * 0.7, 0.01, 0.12);
      }
    }

    // Drums
    const beat = inBar % 2 === 0;
    if (track.drums === 'four') {
      if (beat) this.kick(t, 0.3);
      if (inBar % 2 === 1) this.noise(t, 0.04, 0.05, 7000);
      if (inBar === 2 || inBar === 6) this.noise(t, 0.12, 0.09, 1800);
    } else if (track.drums === 'electro') {
      if (inBar === 0 || inBar === 4) this.kick(t, 0.32);
      if (inBar % 2 === 0) this.noise(t, 0.03, 0.035, 8000);
      if (inBar === 2 || inBar === 6) this.noise(t, 0.1, 0.07, 2000);
    } else if (track.drums === 'lofi') {
      if (inBar === 0) this.kick(t, 0.22);
      if (inBar === 4) this.noise(t, 0.08, 0.05, 2500);
      if (inBar % 2 === 0) this.noise(t, 0.025, 0.022, 6500);
    }
  }

  private tick = (): void => {
    const ctx = this.ensureMaster();
    if (!ctx || !this.playing) return;
    const track = this.defs[this.index];
    const stepDur = 60 / track.bpm / 2;
    if (this.nextStepTime < ctx.currentTime - 0.25) {
      // Timer was throttled (background tab): jump forward without a burst of notes.
      this.nextStepTime = ctx.currentTime + 0.05;
    }
    while (this.nextStepTime < ctx.currentTime + 0.14) {
      this.scheduleStep(track, this.step, this.nextStepTime);
      this.step++;
      this.nextStepTime += stepDur;
    }
    const pos = (this.step % TOTAL_STEPS) * stepDur;
    if (!this.snapshot.playing || Math.floor(pos * 4) !== Math.floor(this.snapshot.position * 4) || this.snapshot.index !== this.index) {
      this.emit();
    }
  };

  private startTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(this.tick, 30);
  }

  play(index?: number): void {
    const ctx = this.ensureMaster();
    if (!ctx) return;
    if (typeof index === 'number' && index >= 0 && index < this.defs.length) {
      if (index !== this.index) {
        this.index = index;
        this.step = 0;
      }
    }
    void ctx.resume().catch(() => undefined);
    this.playing = true;
    this.nextStepTime = ctx.currentTime + 0.08;
    this.startTimer();
    this.emit();
  }

  pause(): void {
    this.playing = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.emit();
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  next(): void {
    this.index = (this.index + 1) % this.defs.length;
    this.step = 0;
    if (this.playing) this.play(this.index);
    else this.emit();
  }

  prev(): void {
    this.index = (this.index - 1 + this.defs.length) % this.defs.length;
    this.step = 0;
    if (this.playing) this.play(this.index);
    else this.emit();
  }

  select(index: number): void {
    if (index < 0 || index >= this.defs.length) return;
    this.index = index;
    this.step = 0;
    if (this.playing) this.play(this.index);
    else this.emit();
  }

  seek(fraction: number): void {
    const f = Math.max(0, Math.min(0.995, fraction));
    this.step = Math.floor(f * TOTAL_STEPS);
    const ctx = audioContext();
    if (ctx) this.nextStepTime = ctx.currentTime + 0.05;
    this.emit();
  }

  stop(): void {
    this.pause();
    this.step = 0;
    this.emit();
  }

  refreshVolume(): void {
    this.ensureMaster();
  }
}

export const musicEngine = new MusicEngine();

// Keep the synth master gain in sync with the system volume slider.
useOS.subscribe((s, prev) => {
  if (s.settings.volume !== prev.settings.volume || s.settings.silent !== prev.settings.silent) {
    musicEngine.refreshVolume();
  }
});
