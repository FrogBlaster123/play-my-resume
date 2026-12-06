// Loads everything in /content/<edition>/ at build time. Add or delete a .md file there to add or remove an item.
import { parse as parseYaml } from 'yaml'
import { marked } from 'marked'

export interface Item {
  slug: string
  title: string
  subtitle?: string
  role?: string
  dates?: string
  location?: string
  tech: string[]
  links: Record<string, string>
  order: number
  /** 'planned' shows an "In progress" badge: for work you haven't finished yet. */
  status?: string
  html: string
}
export interface Profile {
  name: string; tagline: string; location: string; email: string; linkedin: string; github: string; pdf?: string
  education: { school: string; degree: string; graduation: string; cgpa?: string; coursework: string[] }
  html: string
}
export interface SkillCategory { name: string; items: string[] }
export interface Cert { title: string; detail?: string; date?: string; planned?: boolean }
export type EditionName = 'engineering' | 'finance'
export interface Edition { name: EditionName; profile: Profile; skills: SkillCategory[]; certifications: Cert[]; projects: Item[]; experience: Item[] }

/** Split `---\nyaml\n---\nbody` into data + rendered HTML. Throws with the file name on bad input. */
export function parseMarkdown(file: string, raw: string): { data: Record<string, unknown>; html: string } {
  const m = raw.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/)
  if (!m) throw new Error(`${file}: missing frontmatter (the file must start with --- and a second --- line)`)
  let data: unknown
  try { data = parseYaml(m[1]) } catch (e) { throw new Error(`${file}: invalid frontmatter YAML — ${(e as Error).message}`) }
  if (!data || typeof data !== 'object') throw new Error(`${file}: frontmatter is empty`)
  return { data: data as Record<string, unknown>, html: marked.parse(m[2].trim(), { async: false }) }
}

export function parseItem(file: string, raw: string): Item {
  const { data, html } = parseMarkdown(file, raw)
  if (typeof data.title !== 'string' || !data.title) throw new Error(`${file}: "title" is required`)
  if (typeof data.order !== 'number') throw new Error(`${file}: "order" must be a number (1 = first fret)`)
  const str = (k: string) => (data[k] == null ? undefined : String(data[k]))
  return {
    slug: file.split('/').pop()!.replace(/\.md$/, ''),
    title: data.title,
    subtitle: str('subtitle'), role: str('role'), dates: str('dates'), location: str('location'),
    tech: Array.isArray(data.tech) ? data.tech.map(String) : [],
    links: (data.links as Record<string, string>) ?? {},
    order: data.order,
    status: str('status'),
    html,
  }
}

export const loadItems = (files: Record<string, string>) =>
  Object.entries(files).map(([f, raw]) => parseItem(f, raw)).sort((a, b) => a.order - b.order)

const files = import.meta.glob('/content/*/**/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

/** Build one edition from the files under /content/<name>/. Exported for tests. */
export function loadEdition(name: EditionName, all: Record<string, string>): Edition {
  const root = `/content/${name}/`
  const pick = (dir: string) => Object.fromEntries(Object.entries(all).filter(([f]) => f.startsWith(root + dir + '/')))
  const one = (file: string) => {
    const raw = all[root + file]
    if (raw === undefined) throw new Error(`content/${name}/${file} is missing`)
    return parseMarkdown(`content/${name}/${file}`, raw)
  }
  const p = one('profile.md')
  const edition: Edition = {
    name,
    profile: { ...(p.data as Omit<Profile, 'html'>), html: p.html } as Profile,
    skills: one('skills.md').data.categories as SkillCategory[],
    certifications: one('certifications.md').data.items as Cert[],
    projects: loadItems(pick('projects')),
    experience: loadItems(pick('experience')),
  }
  // shortcut: 22 frets is the hard cap per string; split a section if you ever need more.
  for (const key of ['projects', 'experience', 'skills'] as const)
    if (edition[key].length > 22) throw new Error(`content/${name}/${key}: ${edition[key].length} items, but a guitar has only 22 frets`)
  return edition
}

export const editions: Record<EditionName, Edition> = {
  engineering: loadEdition('engineering', files),
  finance: loadEdition('finance', files),
}
