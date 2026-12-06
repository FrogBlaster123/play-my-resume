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
let chain: Chain
const cache = new Map<number, AudioBuffer>()
let muted = typeof localStorage !== 'undefined' && localStorage.getItem('muted') === '1'

function driveCurve(amount: number) {
  const c = new Float32Array(1024)
  for (let i = 0; i < c.length; i++) { const x = (i / 511.5) - 1; c[i] = Math.tanh(amount * x) / Math.tanh(amount) }
  return c
}

// ---------- effects: the four knobs ----------
export type Effect = 'drive' | 'echo' | 'hall' | 'chorus'
export const EFFECTS: Effect[] = ['drive', 'echo', 'hall', 'chorus'] // knob1..knob4
export type EditionSound = 'engineering' | 'finance'
const state: Record<Effect, boolean> = { drive: false, echo: false, hall: false, chorus: false }
let tone: EditionSound = 'engineering'
let stage = false
const effectListeners = new Set<(s: Record<Effect, boolean>) => void>()
export const getEffects = () => ({ ...state })
export const onEffects = (fn: (s: Record<Effect, boolean>) => void) => { effectListeners.add(fn); return () => { effectListeners.delete(fn) } }

interface Chain {
  input: GainNode; drive: WaveShaperNode; driveLevel: GainNode; low: BiquadFilterNode; mid: BiquadFilterNode
  chorusWet: GainNode; echoWet: GainNode; hallWet: GainNode
}

/** voices -> drive -> EQ -> (dry + chorus) -> bus -> (dry + echo + hall) -> out. Works on any context, so it can be rendered offline. */
export function buildChain(c: BaseAudioContext, out: AudioNode): Chain {
  const input = c.createGain()
  const drive = c.createWaveShaper(); drive.oversample = '2x'
  const driveLevel = c.createGain()
  const low = c.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 220
  const mid = c.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 850; mid.Q.value = 0.9
  input.connect(drive).connect(driveLevel).connect(low).connect(mid)

  const bus = c.createGain()
  mid.connect(bus)
  // chorus: a short delay whose time wobbles with a slow LFO
  const chorus = c.createDelay(0.05); chorus.delayTime.value = 0.015
  const lfo = c.createOscillator(); lfo.frequency.value = 0.8
  const depth = c.createGain(); depth.gain.value = 0.004
  lfo.connect(depth).connect(chorus.delayTime); lfo.start()
  const chorusWet = c.createGain(); chorusWet.gain.value = 0
  mid.connect(chorus).connect(chorusWet).connect(bus)

  bus.connect(out)
  // echo: feedback delay
  const echo = c.createDelay(1); echo.delayTime.value = 0.32
  const feedback = c.createGain(); feedback.gain.value = 0.35
  const echoWet = c.createGain(); echoWet.gain.value = 0
  bus.connect(echo).connect(feedback).connect(echo)
  echo.connect(echoWet).connect(out)
  // hall: generated impulse response, no audio files
  const reverb = c.createConvolver()
  const ir = c.createBuffer(2, c.sampleRate * 2.5, c.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch)
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (c.sampleRate * 0.55))
  }
  reverb.buffer = ir
  const hallWet = c.createGain()
  bus.connect(reverb).connect(hallWet).connect(out)
  const ch: Chain = { input, drive, driveLevel, low, mid, chorusWet, echoWet, hallWet }
  applyState(c, ch, true)
  return ch
}

function applyState(c: BaseAudioContext, ch: Chain, instant = false) {
  const set = (p: AudioParam, v: number) => (instant ? (p.value = v) : p.setTargetAtTime(v, c.currentTime, 0.04))
  const rock = tone === 'finance'
  ch.drive.curve = driveCurve(state.drive ? (rock ? 9 : 6) : stage ? 4 : 1.6)
  set(ch.driveLevel.gain, state.drive ? 0.6 : 1)
  set(ch.low.gain, rock ? 4 : 0)
  set(ch.mid.gain, rock ? 5 : 0)
  set(ch.chorusWet.gain, state.chorus ? 0.55 : 0)
  set(ch.echoWet.gain, state.echo ? 0.32 : 0)
  set(ch.hallWet.gain, state.hall ? 0.6 : 0.2)
}
const refresh = () => {
  if (ctx) applyState(ctx, chain)
  const snap = getEffects()
  effectListeners.forEach((l) => l(snap))
}

export function setEffect(name: Effect, on: boolean) { state[name] = on; refresh() }

/** The pickup switch: each resume edition has its own sound. Finance = rock. */
export function applyEdition(e: EditionSound) {
  tone = e
  Object.assign(state, e === 'finance'
    ? { drive: true, echo: false, hall: true, chorus: false }
    : { drive: false, echo: false, hall: false, chorus: false })
  refresh()
}

/** Create the AudioContext; call from a user gesture (browsers block audio before one). */
export function ensureAudio() {
  if (!ctx) {
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = muted ? 0 : 0.7
    master.connect(ctx.destination)
    chain = buildChain(ctx, master)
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
  src.connect(g).connect(chain.input)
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
export function setStage(on: boolean) { stage = on; refresh() }

if (import.meta.env?.DEV && typeof window !== 'undefined') (window as unknown as { __audioState: typeof audioState }).__audioState = audioState // debugging handle, dev only
