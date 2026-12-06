// Plucked-string synth (Karplus–Strong) on plain Web Audio. No audio files.
export const TUNING = [40, 45, 50, 55, 59, 64] // MIDI, low E -> high e
export const midiFor = (string: number, fret: number) => TUNING[string] + fret
export const freqFor = (midi: number) => 440 * 2 ** ((midi - 69) / 12)
/** Visual decay of a string's vibration, seconds; Guitar.tsx uses the same constant. */
export const RING_TAU = 1.1

// Chords as frets per string (low E -> high e), -1 = not played.
export const CHORDS: Record<string, number[]> = {
  G: [3, 2, 0, 0, 0, 3],
  C: [-1, 3, 2, 0, 1, 0],
  D: [-1, -1, 0, 2, 3, 2],
  Em: [0, 2, 2, 0, 0, 0],
  Am: [-1, 0, 2, 2, 1, 0],
}
// Frets that hold content: the inlay frets first (they're musical — the A-string run is a pentatonic-ish climb).
export const FRET_SLOTS = [3, 5, 7, 9, 12, 15, 17, 19, 21, 1, 2, 4, 6, 8, 10, 11, 13, 14, 16, 18, 20, 22]

/** Karplus–Strong: noise burst through a delay line with a 2-tap averaging filter. Pure, so it's testable. */
export function ksSamples(sampleRate: number, freq: number, seconds = 2.5, brightness = 0.5): Float32Array {
  const len = Math.floor(sampleRate * seconds)
  const out = new Float32Array(len)
  const N = Math.max(2, Math.round(sampleRate / freq - 0.5)) // averaging filter adds half a sample of delay
  const rho = 0.997
  let prev = 0
  for (let i = 0; i < N; i++) { // low-passed noise = softer pick
    const r = Math.random() * 2 - 1
    prev = prev + brightness * (r - prev)
    out[i] = prev
  }
  for (let i = N; i < len; i++) out[i] = rho * 0.5 * (out[i - N] + out[i - N - 1 < 0 ? 0 : i - N - 1])
  for (let i = 0; i < N; i++) out[i] *= 0.5 // soften the raw burst
  const fade = Math.floor(sampleRate * 0.3)
  for (let i = 0; i < fade; i++) out[len - 1 - i] *= i / fade
  return out
}

type PluckListener = (string: number, fret: number) => void
const listeners = new Set<PluckListener>()
export const onPluck = (fn: PluckListener) => { listeners.add(fn); return () => { listeners.delete(fn) } }

let ctx: AudioContext | null = null
let master: GainNode
let drive: WaveShaperNode
const cache = new Map<number, AudioBuffer>()
let muted = typeof localStorage !== 'undefined' && localStorage.getItem('muted') === '1'

function driveCurve(amount: number) {
  const c = new Float32Array(1024)
  for (let i = 0; i < c.length; i++) { const x = (i / 511.5) - 1; c[i] = Math.tanh(amount * x) / Math.tanh(amount) }
  return c
}

/** Create the AudioContext; call from a user gesture (browsers block audio before one). */
export function ensureAudio() {
  if (!ctx) {
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = muted ? 0 : 0.7
    drive = ctx.createWaveShaper()
    drive.curve = driveCurve(1.6)
    const reverb = ctx.createConvolver()
    const ir = ctx.createBuffer(2, ctx.sampleRate * 2, ctx.sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch)
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.45))
    }
    reverb.buffer = ir
    const wet = ctx.createGain(); wet.gain.value = 0.22
    drive.connect(master)
    drive.connect(reverb).connect(wet).connect(master)
    master.connect(ctx.destination)
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}
export const audioState = () => ctx?.state ?? 'none'

function bufferFor(midi: number) {
  let b = cache.get(midi)
  if (!b) {
    const s = ksSamples(ctx!.sampleRate, freqFor(midi))
    b = ctx!.createBuffer(1, s.length, ctx!.sampleRate)
    b.copyToChannel(s as Float32Array<ArrayBuffer>, 0)
    cache.set(midi, b)
  }
  return b
}

// The note currently sounding on each string: a real string plays one note at a time.
const voices: ({ src: AudioBufferSourceNode; gain: GainNode } | undefined)[] = []

/** Play one note; delay in seconds. Visual listeners fire when the note sounds. */
export function pluck(string: number, fret = 0, delay = 0, velocity = 1) {
  const c = ensureAudio()
  const at = c.currentTime + delay
  const prev = voices[string]
  if (prev) { // choke the string's previous note when this one starts (short fade, no click)
    prev.gain.gain.setTargetAtTime(0, at, 0.015)
    prev.src.stop(at + 0.1)
  }
  const src = c.createBufferSource()
  src.buffer = bufferFor(midiFor(string, fret))
  const g = c.createGain(); g.gain.value = 0.55 * velocity
  src.connect(g).connect(drive)
  src.start(at)
  voices[string] = { src, gain: g }
  src.onended = () => { if (voices[string]?.src === src) voices[string] = undefined }
  setTimeout(() => listeners.forEach((l) => l(string, fret)), delay * 1000)
}

export function strum(frets: number[], down = true, gap = 0.025) {
  const order = frets.map((f, s) => [s, f]).filter(([, f]) => f >= 0)
  if (!down) order.reverse()
  order.forEach(([s, f], i) => pluck(s, f, i * gap, 0.8))
}

export const isMuted = () => muted
export function setMuted(m: boolean) {
  muted = m
  localStorage.setItem('muted', m ? '1' : '0')
  if (ctx) master.gain.setTargetAtTime(m ? 0 : 0.7, ctx.currentTime, 0.02)
}
/** Stage mode: more amp drive. */
export function setStage(on: boolean) { if (ctx) drive.curve = driveCurve(on ? 4 : 1.6) }

if (import.meta.env?.DEV && typeof window !== 'undefined') (window as unknown as { __audioState: typeof audioState }).__audioState = audioState // debugging handle, dev only
