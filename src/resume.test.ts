import { describe, expect, it } from 'vitest'
import dims from './guitar-dims.json'
import { ksSamples, freqFor, midiFor, FRET_SLOTS } from './audio'
import { parseItem, editions, loadEdition } from './content'

describe('content', () => {
  const { engineering, finance } = editions
  it('loads the engineering edition', () => {
    expect(engineering.projects.map((p) => p.title)).toEqual(['CHI Explorer', 'Kochi Metro Railway', 'SmartTripAI'])
    expect(engineering.experience.map((p) => p.title)).toEqual(['Kshamata NGO'])
    expect(engineering.skills.length).toBeGreaterThan(0)
    expect(engineering.profile.pdf).toBe('/resume.pdf')
  })
  it('loads the finance edition with every project marked planned', () => {
    expect(finance.projects).toHaveLength(4)
    expect(finance.projects.every((p) => p.status === 'planned')).toBe(true)
    expect(finance.profile.pdf).toBeUndefined() // no finance PDF yet, so no download button
  })
  it('never publishes the phone number', () => {
    expect(JSON.stringify(editions)).not.toMatch(/9987/)
  })
  it('rejects an item without a title, naming the file', () => {
    expect(() => parseItem('content/engineering/projects/bad.md', '---\norder: 1\n---\nhi')).toThrow(/bad\.md.*title/)
  })
  it('rejects a file without frontmatter', () => {
    expect(() => parseItem('content/engineering/projects/bad.md', 'no frontmatter')).toThrow(/bad\.md/)
  })
  it('names a missing edition file', () => {
    expect(() => loadEdition('finance', {})).toThrow(/content\/finance\/profile\.md is missing/)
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

describe('sticky zoom', async () => {
  const { pickStop } = await import('./stops')
  // Landscape layout: neck along +x. World positions roughly as the guitar renders.
  const along = { x: 1, y: 0 }
  const poses = [
    { id: 'body' as const, target: { x: -2.9, y: 0 }, along, d: 4.5 },
    { id: 'fretboard' as const, target: { x: 1.2, y: 0 }, along, d: 5.5 },
    { id: 'controls' as const, target: { x: -3.8, y: -1.06 }, along, d: 2.2 },
    { id: 'pegs' as const, target: { x: 4.35, y: 0 }, along, d: 2.2 },
  ]
  it('snaps to the part under the pointer', () => {
    expect(pickStop({ x: 4.5, y: 0.2 }, 2.6, poses)).toBe('pegs')
    expect(pickStop({ x: 0.5, y: 0.1 }, 5, poses)).toBe('fretboard')
    expect(pickStop({ x: -2.5, y: 1.2 }, 5, poses)).toBe('body')
  })
  it('prefers the most specific part (knobs over body)', () => {
    expect(pickStop({ x: -4, y: -1.1 }, 2.5, poses)).toBe('controls')
  })
  it('stays put over empty space or on a deep detail zoom', () => {
    expect(pickStop({ x: 0, y: 3 }, 4, poses)).toBeNull()
    expect(pickStop({ x: 4.4, y: 0 }, 0.6, poses)).toBeNull()
  })
})
