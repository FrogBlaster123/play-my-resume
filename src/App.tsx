import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CHORDS, FRET_SLOTS, applyEdition, ensureAudio, isMuted, onPluck, pluck, setMuted, setStage, strum } from './audio'
import { sectionsFor } from './sections'
import { editions, type EditionName } from './content'
import { STOPS, type StopId, type View } from './stops'
import { Card } from './ui/Card'
import { PlainResume } from './ui/PlainResume'

const Scene = lazy(() => import('./Scene'))
const EASTER_EGG = ['Em', 'C', 'G', 'D']
const POWER = { E5: [0, 2, 2, -1, -1, -1], A5: [-1, 0, 2, 2, -1, -1] }

const useHash = () => {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const on = () => setHash(location.hash)
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return hash
}

// URLs: /  (engineering)   #finance   #resume   #finance-resume
export default function App() {
  const hash = useHash()
  const edition: EditionName = hash.startsWith('#finance') ? 'finance' : 'engineering'
  if (hash.endsWith('resume')) {
    const fin = edition === 'finance'
    return (
      <PlainResume
        ed={editions[edition]}
        guitarHref={fin ? '#finance' : '#'}
        otherHref={fin ? '#resume' : '#finance-resume'}
        otherLabel={fin ? 'Engineering resume' : 'Finance resume'}
      />
    )
  }
  return <Stage edition={edition} />
}

function Stage({ edition }: { edition: EditionName }) {
  const ed = editions[edition]
  const sections = useMemo(() => sectionsFor(ed), [ed])
  const [section, setSection] = useState<number | null>(null)
  const [item, setItem] = useState<number | null>(null)
  const [view, setView] = useState<View>({ kind: 'auto' })
  const [hint, setHint] = useState(true)
  const [muted, setMutedState] = useState(isMuted())
  const [stage, setStageState] = useState(false)
  const chordLog = useRef<string[]>([])
  const reducedMotion = useRef(matchMedia('(prefers-reduced-motion: reduce)').matches).current
  const rock = edition === 'finance'

  useEffect(() => onPluck(() => setHint(false)), [])
  useEffect(() => { applyEdition(edition); setItem(null) }, [edition])

  const select = useCallback((s: number) => {
    setSection(s)
    setItem(null)
    setView({ kind: 'auto' })
  }, [])

  const selectItem = useCallback((i: number) => setItem(i), [])

  const pickItem = useCallback((s: number, i: number) => {
    pluck(s, FRET_SLOTS[i])
    setItem(i)
  }, [])

  const close = useCallback(() => { setSection(null); setItem(null); setView({ kind: 'auto' }) }, [])

  // The pickup switch: flips the resume and the sound. Rising power chords into finance (rock), falling back out.
  const switchEdition = useCallback((next: EditionName) => {
    const [first, second] = next === 'finance' ? [POWER.E5, POWER.A5] : [POWER.A5, POWER.E5]
    strum(first)
    setTimeout(() => strum(second), 260)
    location.hash = next === 'finance' ? 'finance' : ''
  }, [])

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
      const count = sections[section].items.length
      if (!count) return
      if (e.key === 'ArrowRight') pickItem(section, item === null ? 0 : (item + 1) % count)
      if (e.key === 'ArrowLeft') pickItem(section, item === null ? count - 1 : (item - 1 + count) % count)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [section, item, sections, select, close, pickItem])

  // Browsers only allow audio after a user gesture.
  useEffect(() => {
    const unlock = () => ensureAudio()
    window.addEventListener('pointerdown', unlock, { once: true })
    window.addEventListener('keydown', unlock, { once: true })
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock) }
  }, [])

  const focus = view.kind === 'stop' ? view.id : null

  return (
    <div className={`stage${stage || rock ? ' stage--live' : ''}${rock ? ' stage--rock' : ''}${section !== null ? ' stage--open' : ''}`}>
      <Suspense fallback={<div className="loader"><div className="pick" /><p>Tuning up…</p></div>}>
        <Scene
          sections={sections} edition={edition} onEdition={switchEdition} view={view} onView={setView}
          section={section} item={item} stage={stage || rock} reducedMotion={reducedMotion} onSelect={select} onSelectItem={selectItem}
        />
      </Suspense>

      <header className="masthead">
        <h1>{ed.profile.name}{rock && <span className="edition-tag">Finance</span>}</h1>
        <p>{ed.profile.tagline}</p>
      </header>

      <nav className="focus" aria-label="Zoom to part of the guitar">
        {(Object.keys(STOPS) as StopId[]).map((id) => (
          <button key={id} className={focus === id ? 'active' : ''} aria-pressed={focus === id}
            onClick={() => setView(focus === id ? { kind: 'auto' } : { kind: 'stop', id })}>
            {STOPS[id].label}
          </button>
        ))}
        {view.kind !== 'auto' && <button className="reset" onClick={() => setView({ kind: 'auto' })} aria-label="Zoom out">⤢</button>}
      </nav>

      <nav className="strings" aria-label="Sections — one per guitar string">
        {sections.map((sec, s) => (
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
        <Card edition={ed} section={section} item={item} onPickItem={(i) => pickItem(section, i)} onClose={close} />
      )}

      <footer className="dock">
        {hint && <p className="hint">Drag across the strings to strum · scroll to zoom · open Controls for the knobs and switch</p>}
        <div className="chords" role="group" aria-label="Play a chord">
          {Object.keys(CHORDS).map((c) => (
            <button key={c} onClick={() => playChord(c)} aria-label={`Play ${c} chord`}>{c}</button>
          ))}
        </div>
        <div className="tools">
          <button onClick={() => { setMuted(!muted); setMutedState(!muted) }} aria-pressed={muted}>
            {muted ? 'Sound off' : 'Sound on'}
          </button>
          <button onClick={() => switchEdition(rock ? 'engineering' : 'finance')}>
            {rock ? 'Engineering resume' : 'Finance resume'}
          </button>
          <a href={rock ? '#finance-resume' : '#resume'}>Plain resume</a>
        </div>
        {stage && <p className="stage-note" role="status">Stage mode — play Em C G D again to leave</p>}
      </footer>
    </div>
  )
}
