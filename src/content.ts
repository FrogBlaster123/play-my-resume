// Loads everything in /content at build time. Add or delete a .md file there to add or remove an item.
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
  html: string
}
export interface Profile {
  name: string; tagline: string; location: string; email: string; linkedin: string; github: string
  education: { school: string; degree: string; graduation: string; cgpa?: string; coursework: string[] }
  html: string
}
export interface SkillCategory { name: string; items: string[] }
export interface Cert { title: string; detail?: string; date?: string }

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
    html,
  }
}

export const loadItems = (files: Record<string, string>) =>
  Object.entries(files).map(([f, raw]) => parseItem(f, raw)).sort((a, b) => a.order - b.order)

const projectFiles = import.meta.glob('/content/projects/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const experienceFiles = import.meta.glob('/content/experience/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const single = import.meta.glob(['/content/profile.md', '/content/skills.md', '/content/certifications.md'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

const profileMd = parseMarkdown('content/profile.md', single['/content/profile.md'])
export const profile = { ...(profileMd.data as Omit<Profile, 'html'>), html: profileMd.html } as Profile
export const skills = parseMarkdown('content/skills.md', single['/content/skills.md']).data.categories as SkillCategory[]
export const certifications = parseMarkdown('content/certifications.md', single['/content/certifications.md']).data.items as Cert[]
export const projects = loadItems(projectFiles)
export const experience = loadItems(experienceFiles)

// shortcut: 22 frets is the hard cap per string; split a section if you ever need more.
for (const [name, list] of [['projects', projects], ['experience', experience], ['skills', skills]] as const)
  if (list.length > 22) throw new Error(`content/${name}: ${list.length} items, but a guitar has only 22 frets`)
