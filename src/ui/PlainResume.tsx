import type { Edition, Item } from '../content'
import { Badge } from './Card'

// Same content as the guitar, as a plain page: for recruiters, screen readers and anyone without WebGL.
export function PlainResume({ ed, guitarHref, otherHref, otherLabel }: { ed: Edition; guitarHref: string; otherHref: string; otherLabel: string }) {
  const { profile, skills, projects, experience, certifications } = ed
  const e = profile.education
  return (
    <main className="plain">
      <a className="back" href={guitarHref}>← Back to the guitar</a> · <a className="back" href={otherHref}>{otherLabel}</a>
      <h1>{profile.name}</h1>
      <p>{profile.tagline}</p>
      <p>
        {profile.location} · <a href={`mailto:${profile.email}`}>{profile.email}</a> ·{' '}
        <a href={profile.linkedin}>LinkedIn</a> · <a href={profile.github}>GitHub</a>
        {profile.pdf && <> · <a href={profile.pdf} download>PDF</a></>}
      </p>
      <div dangerouslySetInnerHTML={{ __html: profile.html }} />

      <h2>Education</h2>
      <p><strong>{e.school}</strong> — {e.degree}, {e.graduation}{e.cgpa && ` · CGPA ${e.cgpa}`}</p>
      <p>Coursework: {e.coursework.join(', ')}</p>

      <h2>Skills</h2>
      <dl>{skills.map((c) => <div key={c.name}><dt>{c.name}</dt><dd>{c.items.join(', ')}</dd></div>)}</dl>

      <h2>Projects</h2>
      {projects.map((p) => <Entry key={p.slug} it={p} />)}

      <h2>Experience</h2>
      {experience.map((p) => <Entry key={p.slug} it={p} />)}

      <h2>Leadership & certifications</h2>
      <ul>{certifications.map((c) => <li key={c.title}><strong>{c.title}</strong>{c.planned && ' (planned)'}{c.detail && ` — ${c.detail}`}{c.date && ` (${c.date})`}</li>)}</ul>
    </main>
  )
}

function Entry({ it }: { it: Item }) {
  return (
    <article>
      <h3>{it.title}{it.subtitle && ` — ${it.subtitle}`} <Badge it={it} /></h3>
      <p className="meta">{[it.role, it.dates, it.location].filter(Boolean).join(' · ')}{it.tech.length > 0 && ` · ${it.tech.join(', ')}`}</p>
      <div dangerouslySetInnerHTML={{ __html: it.html }} />
    </article>
  )
}
