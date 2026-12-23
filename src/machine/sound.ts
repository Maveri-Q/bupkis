/** Small sounds, made here rather than downloaded. Browsers keep them silent until the first click. */
let audio: AudioContext | null = null;
let on = true;
let clicked = false;
for (const event of ["pointerdown", "keydown"]) addEventListener(event, () => { clicked = true; }, { capture: true, once: true });

const ready = () => (on && clicked ? (audio ??= new AudioContext()) : null);

function rustle(secs: number, pitch: number, volume: number, end = pitch): void {
  const a = ready();
  if (!a) return;
  const now = a.currentTime, length = Math.ceil(a.sampleRate * secs), buffer = a.createBuffer(1, length, a.sampleRate);
  buffer.getChannelData(0).set(Float32Array.from({ length }, () => Math.random() * 2 - 1));
  const source = a.createBufferSource(), filter = a.createBiquadFilter(), gain = a.createGain();
  source.buffer = buffer;
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(pitch, now);
  filter.frequency.exponentialRampToValueAtTime(end, now + secs);
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + secs);
  source.connect(filter).connect(gain).connect(a.destination);
  source.start(now);
}
function beep(pitch: number, secs: number, volume: number, wait = 0): void {
  const a = ready();
  if (!a) return;
  const now = a.currentTime + wait, tone = a.createOscillator(), gain = a.createGain();
  tone.frequency.value = pitch;
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + secs);
  tone.connect(gain).connect(a.destination);
  tone.start(now);
  tone.stop(now + secs);
}

export const sound = {
  get on() { return on; },
  set on(value: boolean) { on = value; },
  line: () => rustle(0.028, 1900, 0.1),
  tear: () => rustle(0.24, 1200, 0.3, 5200),
  accepted: () => { beep(880, 0.12, 0.06); beep(1320, 0.3, 0.06, 0.09); },
  refused: () => beep(220, 0.22, 0.1),
};
