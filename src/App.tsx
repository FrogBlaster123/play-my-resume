import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { CHORDS, FRET_SLOTS, ensureAudio, isMuted, onPluck, pluck, setMuted, setStage, strum } from './audio'
import { SECTIONS } from './sections'
import { profile } from './content'
import { Card } from './ui/Card'
import { PlainResume } from './ui/PlainResume'

const Scene = lazy(() => import('./Scene'))
const EASTER_EGG = ['Em', 'C', 'G', 'D']

const useHash = () => {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const on = () => setHash(location.hash)
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return hash
}

export default function App() {
  const hash = useHash()
  if (hash === '#resume') return <PlainResume />
  return <Stage />
}

function Stage() {
  const [section, setSection] = useState<number | null>(null)
  const [item, setItem] = useState<number | null>(null)
  const [hint, setHint] = useState(true)
  const [muted, setMutedState] = useState(isMuted())
  const [stage, setStageState] = useState(false)
  const chordLog = useRef<string[]>([])
  const reducedMotion = useRef(matchMedia('(prefers-reduced-motion: reduce)').matches).current

  useEffect(() => onPluck(() => setHint(false)), [])

  const select = useCallback((s: number) => {
    setSection(s)
    setItem(null)
    // Skills string: run up the frets so each skill category lights up.
    if (s === 1) SECTIONS[1].items.forEach((_, i) => pluck(1, FRET_SLOTS[i], 0.15 * (i + 1), 0.7))
  }, [])

  const selectItem = useCallback((i: number) => setItem(i), [])

  const pickItem = useCallback((s: number, i: number) => {
    pluck(s, FRET_SLOTS[i])
    setItem(i)
  }, [])

  const close = useCallback(() => { setSection(null); setItem(null) }, [])

  const playChord = (name: string) => {
    strum(CHORDS[name])
    chordLog.current = [...chordLog.current, name].slice(-EASTER_EGG.length)
    if (chordLog.current.join() === EASTER_EGG.join()) {
      chordLog.current = []
      setStageState((on) => { setStage(!on); return !on })
    }
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea')) return
      const n = Number(e.key)
      if (n >= 1 && n <= 6) { pluck(n - 1); select(n - 1); return }
      if (e.key === 'Escape') { close(); return }
      if (section === null) return
      const count = SECTIONS[section].items.length
      if (!count) return
      if (e.key === 'ArrowRight') pickItem(section, item === null ? 0 : (item + 1) % count)
      if (e.key === 'ArrowLeft') pickItem(section, item === null ? count - 1 : (item - 1 + count) % count)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [section, item, select, close, pickItem])

  // Browsers only allow audio after a user gesture.
  useEffect(() => {
    const unlock = () => ensureAudio()
    window.addEventListener('pointerdown', unlock, { once: true })
    window.addEventListener('keydown', unlock, { once: true })
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock) }
  }, [])

  return (
    <div className={`stage${stage ? ' stage--live' : ''}${section !== null ? ' stage--open' : ''}`}>
      <Suspense fallback={<div className="loader"><div className="pick" /><p>Tuning up…</p></div>}>
        <Scene section={section} item={item} stage={stage} reducedMotion={reducedMotion} onSelect={select} onSelectItem={selectItem} />
      </Suspense>

      <header className="masthead">
        <h1>{profile.name}</h1>
        <p>{profile.tagline}</p>
      </header>

      <nav className="strings" aria-label="Sections — one per guitar string">
        {SECTIONS.map((sec, s) => (
          <button
            key={s}
            className={section === s ? 'active' : ''}
            aria-pressed={section === s}
            aria-label={`${sec.label} (string ${sec.note}, key ${s + 1})`}
            onClick={() => { pluck(s); select(s) }}
          >
            <span className="note">{sec.note}</span>
            <span className="key">{s + 1}</span>
            {sec.label}
          </button>
        ))}
      </nav>

      {section !== null && (
        <Card section={section} item={item} onPickItem={(i) => pickItem(section, i)} onClose={close} />
      )}

      <footer className="dock">
        {hint && <p className="hint">Drag across the strings to strum · tap one to open it · or press 1–6</p>}
        <div className="chords" role="group" aria-label="Play a chord">
          {Object.keys(CHORDS).map((c) => (
            <button key={c} onClick={() => playChord(c)} aria-label={`Play ${c} chord`}>{c}</button>
          ))}
        </div>
        <div className="tools">
          <button onClick={() => { setMuted(!muted); setMutedState(!muted) }} aria-pressed={muted}>
            {muted ? 'Sound off' : 'Sound on'}
          </button>
          <a href="#resume">Plain resume</a>
        </div>
        {stage && <p className="stage-note" role="status">Stage mode — play Em C G D again to leave</p>}
      </footer>
    </div>
  )
}
