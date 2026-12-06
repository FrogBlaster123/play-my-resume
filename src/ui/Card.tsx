import { useEffect, useRef } from 'react'
import type { Edition, Item } from '../content'
import { FRET_SLOTS } from '../audio'
import { sectionsFor } from '../sections'

interface Props { edition: Edition; section: number; item: number | null; onPickItem: (i: number) => void; onClose: () => void }

export function Card({ edition: ed, section, item, onPickItem, onClose }: Props) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => { ref.current?.scrollTo({ top: 0 }) }, [section, item])
  const sec = sectionsFor(ed)[section]
  return (
    <aside ref={ref} className="card" aria-live="polite" aria-label={sec.label}>
      <button className="close" onClick={onClose} aria-label="Close (Esc)">×</button>
      <p className="eyebrow">String {sec.note} · {sec.label}</p>
      {section === 0 && <About ed={ed} />}
      {section === 1 && <Skills ed={ed} active={item} onPick={onPickItem} />}
      {section === 2 && <ItemList list={ed.projects} item={item} onPick={onPickItem} noun="project" />}
      {section === 3 && <ItemList list={ed.experience} item={item} onPick={onPickItem} noun="role" />}
      {section === 4 && <Leadership ed={ed} />}
      {section === 5 && <Contact ed={ed} />}
    </aside>
  )
}

function About({ ed }: { ed: Edition }) {
  const profile = ed.profile
  const e = profile.education
  return (
    <>
      <h2>{profile.name}</h2>
      <div className="prose" dangerouslySetInnerHTML={{ __html: profile.html }} />
      <h3>Education</h3>
      <p><strong>{e.school}</strong><br />{e.degree}<br />{e.graduation}{e.cgpa && ` · CGPA ${e.cgpa}`}</p>
      <ul className="chips">{e.coursework.map((c) => <li key={c}>{c}</li>)}</ul>
    </>
  )
}

function Skills({ ed, active, onPick }: { ed: Edition; active: number | null; onPick: (i: number) => void }) {
  return (
    <>
      <h2>Skills</h2>
      <p className="muted">Each glowing fret is one skill set. Click one, or use ← →.</p>
      {ed.skills.map((cat, i) => (
        <section key={cat.name} className={`skill${active === i ? ' skill--on' : ''}`}>
          <button className="fret-link" onClick={() => onPick(i)}><span>fret {FRET_SLOTS[i]}</span>{cat.name}</button>
          <ul className="chips">{cat.items.map((s) => <li key={s}>{s}</li>)}</ul>
        </section>
      ))}
    </>
  )
}

function ItemList({ list, item, onPick, noun }: { list: Item[]; item: number | null; onPick: (i: number) => void; noun: string }) {
  if (item !== null && list[item]) return <ItemDetail it={list[item]} />
  return (
    <>
      <h2>{noun === 'project' ? 'Projects' : 'Experience'}</h2>
      <p className="muted">Each {noun} lives on a fret. Click a glowing fret, or pick one here.</p>
      <ul className="item-list">
        {list.map((it, i) => (
          <li key={it.slug}>
            <button className="fret-link" onClick={() => onPick(i)}>
              <span>fret {FRET_SLOTS[i]}</span>{it.title}{it.subtitle && <em> · {it.subtitle}</em>}<Badge it={it} />
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

function ItemDetail({ it }: { it: Item }) {
  return (
    <>
      <h2>{it.title} <Badge it={it} /></h2>
      {it.subtitle && <p className="subtitle">{it.subtitle}</p>}
      <p className="meta">{[it.role, it.dates, it.location].filter(Boolean).join(' · ')}</p>
      <div className="prose" dangerouslySetInnerHTML={{ __html: it.html }} />
      {it.tech.length > 0 && <ul className="chips">{it.tech.map((t) => <li key={t}>{t}</li>)}</ul>}
      {Object.keys(it.links).length > 0 && (
        <p className="links">{Object.entries(it.links).map(([k, v]) => <a key={k} href={v} target="_blank" rel="noreferrer">{k} ↗</a>)}</p>
      )}
    </>
  )
}

function Leadership({ ed }: { ed: Edition }) {
  return (
    <>
      <h2>Leadership & certifications</h2>
      <ul className="cert-list">
        {ed.certifications.map((c) => (
          <li key={c.title}><strong>{c.title}</strong>{c.planned && <span className="badge">Planned</span>}{c.date && <span className="date">{c.date}</span>}{c.detail && <p>{c.detail}</p>}</li>
        ))}
      </ul>
    </>
  )
}

function Contact({ ed }: { ed: Edition }) {
  const profile = ed.profile
  return (
    <>
      <h2>Let's talk</h2>
      <p>{profile.location}</p>
      <ul className="contact">
        <li><a href={`mailto:${profile.email}`}>{profile.email}</a></li>
        <li><a href={profile.linkedin} target="_blank" rel="noreferrer">LinkedIn ↗</a></li>
        <li><a href={profile.github} target="_blank" rel="noreferrer">GitHub ↗</a></li>
      </ul>
      {profile.pdf && <a className="download" href={profile.pdf} download={`${profile.name} Resume.pdf`}>Download resume (PDF)</a>}
    </>
  )
}

export const Badge = ({ it }: { it: Item }) => (it.status === 'planned' ? <span className="badge">In progress</span> : null)
