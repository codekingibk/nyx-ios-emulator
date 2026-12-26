/** Tiny WebAudio helper shared by ringtones, notification chimes, key tones and the Music app. */

let ctx: AudioContext | null = null;

export function audioContext(): AudioContext | null {
  try {
    if (!ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    return ctx;
  } catch {
    return null;
  }
}

export function masterGain(): GainNode | null {
  const c = audioContext();
  if (!c) return null;
  const g = c.createGain();
  g.gain.value = 0.12;
  g.connect(c.destination);
  return g;
}

/** Plays a short sine/square blip. */
export function blip(freq: number, durationMs = 90, type: OscillatorType = 'sine', gain = 0.12, when = 0): void {
  const c = audioContext();
  if (!c) return;
  try {
    const t0 = c.currentTime + when;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + durationMs / 1000);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + durationMs / 1000 + 0.03);
  } catch {
    /* ignore */
  }
}

export type ToneName = 'key' | 'send' | 'receive' | 'lock' | 'unlock' | 'chime' | 'alarm' | 'shutter' | 'ring' | 'error' | 'tick';

export function playTone(name: ToneName, volume = 0.65): void {
  const v = Math.max(0, Math.min(1, volume));
  switch (name) {
    case 'key':
      blip(1300, 50, 'sine', 0.07 * v);
      break;
    case 'send':
      blip(1175, 80, 'sine', 0.1 * v);
      blip(1568, 110, 'sine', 0.09 * v, 0.07);
      break;
    case 'receive':
      blip(1568, 90, 'sine', 0.1 * v);
      blip(1175, 130, 'sine', 0.09 * v, 0.09);
      break;
    case 'lock':
      blip(620, 60, 'triangle', 0.08 * v);
      break;
    case 'unlock':
      blip(880, 70, 'triangle', 0.08 * v);
      blip(1320, 90, 'sine', 0.06 * v, 0.05);
      break;
    case 'chime':
      blip(1318.5, 420, 'sine', 0.11 * v);
      blip(1760, 520, 'sine', 0.07 * v, 0.11);
      blip(2093, 620, 'sine', 0.04 * v, 0.2);
      break;
    case 'alarm':
      for (let i = 0; i < 6; i++) blip(i % 2 === 0 ? 880 : 1100, 120, 'square', 0.07 * v, i * 0.16);
      break;
    case 'shutter':
      blip(2400, 18, 'square', 0.08 * v);
      blip(900, 40, 'triangle', 0.1 * v, 0.03);
      break;
    case 'ring':
      for (let i = 0; i < 4; i++) {
        blip(660, 260, 'sine', 0.1 * v, i * 0.55);
        blip(880, 260, 'sine', 0.1 * v, i * 0.55 + 0.27);
      }
      break;
    case 'error':
      blip(220, 140, 'sawtooth', 0.07 * v);
      break;
    case 'tick':
      blip(1000, 14, 'square', 0.04 * v);
      break;
  }
}
