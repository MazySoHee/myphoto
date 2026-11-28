/**
 * myphoto — synthesizer audio mekanis kamera (Web Audio API).
 * Tanpa file MP3, nol latensi. Semua fungsi aman dipanggil saat SSR (no-op).
 */

type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext };

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;

  if (!audioCtx) {
    const Ctor = window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
    if (!Ctor) return null;
    try {
      audioCtx = new Ctor({ latencyHint: 'interactive' });
    } catch {
      try {
        audioCtx = new Ctor();
      } catch {
        return null;
      }
    }
  }

  const ctx: AudioContext | null = audioCtx;
  if (!ctx) return null;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined);
  }
  return ctx;
}

/** Buffer white noise 1 detik, dibuat sekali lalu dipakai ulang. */
function getNoise(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer;
  const length = Math.floor(ctx.sampleRate);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  noiseBuffer = buffer;
  return buffer;
}

/** Envelope attack/release eksponensial yang halus (tanpa klik). */
function envelope(param: AudioParam, t: number, attack: number, peak: number, release: number): void {
  param.cancelScheduledValues(t);
  param.setValueAtTime(0.0001, t);
  param.exponentialRampToValueAtTime(peak, t + attack);
  param.exponentialRampToValueAtTime(0.0001, t + attack + release);
}

/**
 * Panggil sekali dari event klik/tap pengguna agar browser (terutama iOS Safari)
 * mengizinkan audio. Aman dipanggil berkali-kali.
 */
export function unlockAudio(): void {
  getContext();
}

/** Beep timer analog yang lembut. Detik terakhir: nada lebih tinggi & lebih panjang. */
export function playBeep(isLastSecond = false): void {
  const ctx = getContext();
  if (!ctx) return;

  const t = ctx.currentTime + 0.005;
  const freq = isLastSecond ? 1318.5 : 880;
  const duration = isLastSecond ? 0.3 : 0.13;

  const master = ctx.createGain();
  envelope(master.gain, t, 0.008, isLastSecond ? 0.24 : 0.18, duration);
  master.connect(ctx.destination);

  const body = ctx.createOscillator();
  body.type = 'sine';
  body.frequency.setValueAtTime(freq, t);
  body.frequency.exponentialRampToValueAtTime(freq * 0.985, t + duration);
  body.connect(master);

  const overtone = ctx.createOscillator();
  const overtoneGain = ctx.createGain();
  overtone.type = 'sine';
  overtone.frequency.setValueAtTime(freq * 2, t);
  overtoneGain.gain.value = 0.16;
  overtone.connect(overtoneGain).connect(master);

  body.start(t);
  overtone.start(t);
  body.stop(t + duration + 0.06);
  overtone.stop(t + duration + 0.06);
}

/** Klik shutter film: dua klik noise (buka & tutup) + thump mekanis rendah. */
export function playShutterSound(): void {
  const ctx = getContext();
  if (!ctx) return;

  const t = ctx.currentTime + 0.005;

  const click = (start: number, centerHz: number, peak: number, duration: number): void => {
    const src = ctx.createBufferSource();
    src.buffer = getNoise(ctx);

    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = centerHz;
    band.Q.value = 0.9;

    const gain = ctx.createGain();
    envelope(gain.gain, start, 0.003, peak, duration);

    src.connect(band).connect(gain).connect(ctx.destination);
    src.start(start, Math.random() * 0.5);
    src.stop(start + duration + 0.03);
  };

  click(t, 3200, 0.55, 0.045); // shutter membuka — renyah
  click(t + 0.058, 1800, 0.38, 0.065); // shutter menutup — sedikit lebih dalam

  const thump = ctx.createOscillator();
  const thumpGain = ctx.createGain();
  thump.type = 'sine';
  thump.frequency.setValueAtTime(190, t);
  thump.frequency.exponentialRampToValueAtTime(46, t + 0.09);
  envelope(thumpGain.gain, t, 0.004, 0.5, 0.11);
  thump.connect(thumpGain).connect(ctx.destination);
  thump.start(t);
  thump.stop(t + 0.14);
}

/** Desis motor halus (~1.7 detik) saat photostrip "dicetak". */
export function playDevelopSound(): void {
  const ctx = getContext();
  if (!ctx) return;

  const t = ctx.currentTime + 0.02;
  const duration = 1.7;

  // Motor: sawtooth rendah → lowpass → tremolo halus
  const motor = ctx.createOscillator();
  motor.type = 'sawtooth';
  motor.frequency.setValueAtTime(58, t);
  motor.frequency.linearRampToValueAtTime(92, t + 0.5);
  motor.frequency.linearRampToValueAtTime(74, t + duration);

  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = 380;
  lowpass.Q.value = 2;

  const tremolo = ctx.createGain();
  tremolo.gain.value = 0.85;
  const lfo = ctx.createOscillator();
  const lfoDepth = ctx.createGain();
  lfo.frequency.value = 24;
  lfoDepth.gain.value = 0.15;
  lfo.connect(lfoDepth).connect(tremolo.gain);

  const motorGain = ctx.createGain();
  motorGain.gain.setValueAtTime(0.0001, t);
  motorGain.gain.exponentialRampToValueAtTime(0.09, t + 0.18);
  motorGain.gain.setValueAtTime(0.09, t + duration - 0.4);
  motorGain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

  motor.connect(lowpass).connect(tremolo).connect(motorGain).connect(ctx.destination);

  // Desis kertas/printer: noise terfilter
  const hiss = ctx.createBufferSource();
  hiss.buffer = getNoise(ctx);
  hiss.loop = true;
  const hissBand = ctx.createBiquadFilter();
  hissBand.type = 'bandpass';
  hissBand.frequency.value = 4200;
  hissBand.Q.value = 0.7;
  const hissGain = ctx.createGain();
  hissGain.gain.setValueAtTime(0.0001, t);
  hissGain.gain.exponentialRampToValueAtTime(0.05, t + 0.25);
  hissGain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  hiss.connect(hissBand).connect(hissGain).connect(ctx.destination);

  motor.start(t);
  lfo.start(t);
  hiss.start(t);
  const end = t + duration + 0.1;
  motor.stop(end);
  lfo.stop(end);
  hiss.stop(end);
}