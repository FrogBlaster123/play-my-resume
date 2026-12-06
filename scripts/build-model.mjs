// OBJ + 4K textures -> public/models/sg.glb (compressed) + src/guitar-dims.json (measured string/fret geometry).
// Needs the raw sources in source/ and textures/ (gitignored). Run: npm run model
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import obj2gltf from 'obj2gltf'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { weld, join, prune, dedup, flatten, meshopt, textureCompress } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer'

const ROOT = path.resolve(import.meta.dirname, '..')
const TMP = path.join(ROOT, '.tmp')
const TEX = path.join(ROOT, 'textures')
const OBJ = path.join(ROOT, 'source', 'SG.obj')
fs.mkdirSync(TMP, { recursive: true })
const SIZE = 2048

// ---------- 1. measure strings + frets straight from the OBJ ----------
const groups = new Map()
const verts = []
let cur = null
for (const line of fs.readFileSync(OBJ, 'utf8').split('\n')) {
  if (line.startsWith('v ')) verts.push(line.split(/\s+/).slice(1, 4).map(Number))
  else if (line.startsWith('g ')) { cur = line.slice(2).trim(); if (!groups.has(cur)) groups.set(cur, new Set()) }
  else if (line.startsWith('f ') && cur) for (const t of line.trim().split(/\s+/).slice(1)) groups.get(cur).add(parseInt(t) - 1)
}
const groupPts = (prefix) => {
  const name = [...groups.keys()].find((k) => k.startsWith(prefix))
  if (!name) throw new Error(`OBJ group ${prefix}* not found`)
  return [...groups.get(name)].map((i) => verts[i])
}

// Cluster sorted 1-D values into groups separated by gaps > minGap.
function cluster(values, minGap) {
  const s = [...values].sort((a, b) => a - b)
  const out = [[s[0]]]
  for (let i = 1; i < s.length; i++) (s[i] - s[i - 1] > minGap ? out.push([s[i]]) : out.at(-1).push(s[i]))
  return out
}
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length

const frets = cluster(groupPts('fret').map((p) => p[1]), 0.004).map(mean).sort((a, b) => b - a) // fret 1 (near nut) first
const nutPts = groupPts('Cube.024') // the nut block
const nutY = mean(nutPts.map((p) => p[1]))
const nutTopZ = Math.max(...nutPts.map((p) => p[2]))

const stringPts = groupPts('string')
// String vertices inside a narrow Y band at nut and at bridge, clustered by X -> 6 strings.
function stringXs(y0, band) {
  const pts = stringPts.filter((p) => Math.abs(p[1] - y0) < band)
  const cl = cluster(pts.map((p) => p[0]), 0.002)
  if (cl.length !== 6) throw new Error(`expected 6 strings near y=${y0}, got ${cl.length}`)
  return cl.map((c) => ({ x: (Math.min(...c) + Math.max(...c)) / 2, thick: Math.max(...c) - Math.min(...c) }))
}
const saddleY = 0.027
const atNut = stringXs(nutY, 0.006)
const atBridge = stringXs(saddleY, 0.006)
const zAt = (y) => Math.max(...stringPts.filter((p) => Math.abs(p[1] - y) < 0.006).map((p) => p[2]))
const bridgeZ = zAt(saddleY)
const nutZ = Math.max(zAt(nutY), nutTopZ)

// Order strings low E -> high e: the thickest string is low E.
let strings = atNut.map((n, i) => ({
  nut: [n.x, nutY, nutZ],
  bridge: [atBridge[i].x, saddleY, bridgeZ],
  thick: n.thick + atBridge[i].thick,
}))
if (strings[0].thick < strings[5].thick) strings.reverse()
strings = strings.map(({ nut, bridge }) => ({ nut, bridge }))

const dims = { units: 'model (meters, guitar upright along +Y, front +Z)', strings, frets, nutY, bridgeY: saddleY }
fs.writeFileSync(path.join(ROOT, 'src', 'guitar-dims.json'), JSON.stringify(dims, null, 2))
console.log(`dims: 6 strings, ${frets.length} frets, nutY=${nutY.toFixed(4)}`)

// ---------- 2. textures: resize + pack ORM ----------
const tex = (f) => path.join(TEX, f)
await sharp(tex('Gibson_SG_Material_BaseColor.png')).resize(SIZE, SIZE).png().toFile(path.join(TMP, 'base.png'))
await sharp(tex('Gibson_SG_Material_Normal.png')).resize(SIZE, SIZE).png().toFile(path.join(TMP, 'normal.png'))
const grey = (f) => sharp(tex(f)).resize(SIZE, SIZE).extractChannel(0).raw().toBuffer()
const [ao, rough, metal] = await Promise.all([
  grey('Material_ambient_occlusion.png'), grey('Gibson_SG_Material_Roughness.png'), grey('Gibson_SG_Material_Metallic.png'),
])
const orm = Buffer.alloc(SIZE * SIZE * 3)
for (let i = 0; i < SIZE * SIZE; i++) { orm[i * 3] = ao[i]; orm[i * 3 + 1] = rough[i]; orm[i * 3 + 2] = metal[i] }
await sharp(orm, { raw: { width: SIZE, height: SIZE, channels: 3 } }).png().toFile(path.join(TMP, 'orm.png'))

// ---------- 3. OBJ -> GLB with PBR textures ----------
// The OBJ's mtllib points at a missing file, so obj2gltf's texture overrides don't apply; textures are attached below.
const glb = await obj2gltf(OBJ, { binary: true })

// ---------- 4. drop modelled strings, optimize, compress ----------
await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder,
})
const doc = await io.readBinary(new Uint8Array(glb))
// Keep only the string pieces past the nut (to the tuners) and behind the saddles (to the tailpiece);
// the vibrating span between them is drawn live by Guitar.tsx.
let removed = 0
for (const node of doc.getRoot().listNodes()) {
  const n = (node.getName() + ' ' + (node.getMesh()?.getName() ?? '')).toLowerCase()
  if (!n.includes('string') || !node.getMesh()) continue
  for (const prim of node.getMesh().listPrimitives()) {
    const pos = prim.getAttribute('POSITION'), idx = prim.getIndices()
    const src = idx.getArray(), keep = []
    for (let t = 0; t < src.length; t += 3) {
      const ys = [0, 1, 2].map((k) => pos.getElement(src[t + k], [])[1])
      if (ys.every((y) => y >= nutY - 0.003) || ys.every((y) => y <= saddleY + 0.003)) keep.push(src[t], src[t + 1], src[t + 2])
      else removed++
    }
    idx.setArray(new Uint32Array(keep))
  }
}
if (!removed) throw new Error('modelled strings not found in GLB')

const texture = (name) => doc.createTexture(name).setMimeType('image/png').setImage(fs.readFileSync(path.join(TMP, `${name}.png`)))
const base = texture('base'), normal = texture('normal'), ormTex = texture('orm')
for (const mat of doc.getRoot().listMaterials()) {
  mat.setBaseColorFactor([1, 1, 1, 1]).setBaseColorTexture(base)
    .setNormalTexture(normal)
    .setMetallicFactor(1).setRoughnessFactor(1).setMetallicRoughnessTexture(ormTex)
    .setOcclusionTexture(ormTex)
}
for (const prim of doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()))
  if (!prim.getAttribute('TEXCOORD_0')) throw new Error('mesh has no UVs; textures would not map')
// Parts that move in the browser stay separate nodes; everything else is merged into one mesh.
const MOVING = { 'Circle.079': 'knob1', 'Circle.108': 'knob2', 'Circle.109': 'knob3', 'Circle.116': 'knob4', 'Circle.094': 'switch' }
const found = new Set()
for (const node of doc.getRoot().listNodes()) {
  const key = Object.keys(MOVING).find((k) => node.getName().startsWith(k + '_') || node.getName() === k)
  node.setName(key ? MOVING[key] : '')
  node.getMesh()?.setName(key ? MOVING[key] : '')
  if (key) found.add(key)
}
if (found.size !== Object.keys(MOVING).length) throw new Error(`moving parts missing: ${Object.keys(MOVING).filter((k) => !found.has(k))}`)
await doc.transform(
  dedup(), flatten(), join({ keepNamed: true }), weld(), prune(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 82 }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
)
const outPath = path.join(ROOT, 'public', 'models', 'sg.glb')
fs.writeFileSync(outPath, await io.writeBinary(doc))
console.log(`glb: ${(fs.statSync(outPath).size / 1e6).toFixed(2)} MB (cut ${removed} string triangles)`)
