# Play my resume — a 3D Gibson SG portfolio

Strum a 3D Gibson SG to explore Kaustubh Kantekar's projects, skills and experience.
React + Three.js (React Three Fiber). The guitar sounds are synthesised live (Karplus–Strong), so there are no audio files.

| String | Section | Frets |
|---|---|---|
| E (top) | About + education | — |
| A | Skills | one fret per skill group |
| D | Projects | one fret per project |
| G | Experience | one fret per internship/job |
| B | Leadership & certifications | — |
| e (bottom) | Contact + resume PDF | — |

## Add, edit or remove a project or internship

Everything on the site comes from the `content/` folder.

1. **Add:** copy a file in `content/projects/` (or `content/experience/`), rename it, and edit it:
   ```md
   ---
   title: My New Project          # required
   subtitle: One-line description
   role: Backend Engineer
   dates: Jan '27 – Mar '27
   tech: [Python, FastAPI]
   links: { github: "https://github.com/FrogBlaster123/my-project", demo: "https://..." }
   order: 1                        # required — 1 = first fret; renumber the others as you like
   ---
   - What you built, as bullet points. **Bold** works.
   ```
   **Remove:** delete the file. **Edit:** change the file.
2. Check it locally (optional): `npm run dev` and open http://localhost:5173
3. `git add -A && git commit -m "Add my new project" && git push`. Vercel rebuilds and publishes in about a minute.

If a file is missing `title` or `order`, or its `---` block is broken, the build fails with the file name, so a broken file never goes live.
Profile, skills and certifications live in `content/profile.md`, `content/skills.md` and `content/certifications.md`.
To update the downloadable PDF, replace `public/resume.pdf`.

## Develop

```
npm install
npm run dev      # local site
npm test         # content, guitar geometry and synth tests
npm run build    # production build into dist/
```

## The 3D model

`public/models/sg.glb` (about 1 MB) is generated from the raw OBJ and 4K textures by `npm run model`
(`scripts/build-model.mjs`). The raw sources (`source/`, `textures/`) are not in git; you only need them to regenerate the model.
The script also measures the real string and fret positions into `src/guitar-dims.json`, which places the animated strings and fret dots.

## Deploy (Vercel)

Push this repo to GitHub, then in Vercel: **Add New → Project → import the repo → Deploy**. Vercel detects Vite automatically; no settings needed.
