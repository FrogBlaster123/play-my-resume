import type { Edition } from './content'

export interface Section { note: string; label: string; items: { title: string }[] }

// One section per string, low E (top) -> high e (bottom).
export const sectionsFor = (e: Edition): Section[] => [
  { note: 'E', label: 'About', items: [] },
  { note: 'A', label: 'Skills', items: e.skills.map((s) => ({ title: s.name })) },
  { note: 'D', label: 'Projects', items: e.projects },
  { note: 'G', label: 'Experience', items: e.experience },
  { note: 'B', label: 'Leadership', items: [] },
  { note: 'e', label: 'Contact', items: [] },
]
