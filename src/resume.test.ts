import { describe, expect, it } from 'vitest'
import dims from './guitar-dims.json'
import { ksSamples, freqFor, midiFor, FRET_SLOTS } from './audio'
import { parseItem, projects, experience, skills, profile } from './content'

describe('content', () => {
  it('loads all launch content', () => {
    expect(projects.map((p) => p.title)).toEqual(['CHI Explorer', 'Kochi Metro Railway', 'SmartTripAI'])
    expect(experience.map((p) => p.title)).toEqual(['Kshamata NGO'])
    expect(skills.length).toBeGreaterThan(0)
    expect(profile.email).toContain('@')
  })
  it('never publishes the phone number', () => {
    expect(JSON.stringify({ profile, projects, experience })).not.toMatch(/9987/)
  })
  it('rejects an item without a title, naming the file', () => {
    expect(() => parseItem('content/projects/bad.md', '---\norder: 1\n---\nhi')).toThrow(/bad\.md.*title/)
  })
  it('rejects a file without frontmatter', () => {
    expect(() => parseItem('content/projects/bad.md', 'no frontmatter')).toThrow(/bad\.md/)
  })
})

describe('guitar dims', () => {
  it('has 6 strings and 22 frets ordered from the nut down', () => {
    expect(dims.strings).toHaveLength(6)
    expect(dims.frets).toHaveLength(22)
    for (let i = 1; i < dims.frets.length; i++) expect(dims.frets[i]).toBeLessThan(dims.frets[i - 1])
    expect(dims.frets[0]).toBeLessThan(dims.nutY)
  })
  it('fret spacing follows the 12th-root-of-2 rule (real scale length)', () => {
    const scale = dims.nutY - dims.bridgeY
    const fret12 = dims.nutY - dims.frets[11]
    expect(fret12 / scale).toBeGreaterThan(0.45)
    expect(fret12 / scale).toBeLessThan(0.55)
  })
  it('content fret slots are unique and on the neck', () => {
    expect(new Set(FRET_SLOTS).size).toBe(22)
    expect(Math.max(...FRET_SLOTS)).toBe(22)
  })
})

describe('Karplus–Strong synth', () => {
  const sr = 44100
  // Autocorrelation pitch: first lag whose correlation is within 90% of the best (avoids octave errors).
  function pitch(s: Float32Array) {
    const from = Math.floor(sr * 0.1), win = 4096
    const corr = (lag: number) => { let c = 0; for (let i = 0; i < win; i++) c += s[from + i] * s[from + i + lag]; return c }
    const lags: [number, number][] = []
    for (let lag = Math.floor(sr / 1500); lag < sr / 60; lag++) lags.push([lag, corr(lag)])
    const best = Math.max(...lags.map(([, c]) => c))
    const lag = lags.find(([l, c], i) => c > 0.9 * best && c >= lags[i - 1]?.[1] && c >= (lags[i + 1]?.[1] ?? 0))![0]
    return sr / lag
  }
  it('is not silent', () => {
    const s = ksSamples(sr, 110)
    expect(Math.max(...s.slice(sr * 0.5, sr * 0.6).map(Math.abs))).toBeGreaterThan(0.01)
  })
  it.each([[0, 0], [1, 0], [3, 5], [5, 0], [5, 12]])('string %i fret %i is in tune within 3%%', (st, fr) => {
    const f = freqFor(midiFor(st, fr))
    // lowpass the noisy partials: KS's fundamental dominates after 200ms
    expect(Math.abs(pitch(ksSamples(sr, f)) - f) / f).toBeLessThan(0.03)
  })
})
