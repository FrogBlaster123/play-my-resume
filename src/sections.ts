import { projects, experience, skills } from './content'

export interface Section { note: string; label: string; items: { title: string }[] }

// One section per string, low E (top) -> high e (bottom).
export const SECTIONS: Section[] = [
  { note: 'E', label: 'About', items: [] },
  { note: 'A', label: 'Skills', items: skills.map((s) => ({ title: s.name })) },
  { note: 'D', label: 'Projects', items: projects },
  { note: 'G', label: 'Experience', items: experience },
  { note: 'B', label: 'Leadership', items: [] },
  { note: 'e', label: 'Contact', items: [] },
]
