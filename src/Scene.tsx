import { Suspense, useEffect, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Environment, Lightformer, Float, PerformanceMonitor, AdaptiveDpr, useProgress } from '@react-three/drei'
import * as THREE from 'three'
import { Guitar, fingerY } from './Guitar'
import { FRET_SLOTS } from './audio'
import type { Section } from './sections'
import type { EditionName } from './content'
import { STOPS, pickStop, type StopId, type View } from './stops'

const SCALE = 10
const CENTER = 0.33 // model Y of the guitar's middle
const FOV = 35

// Camera pose per section, in world units (guitar spans x ≈ -5 (body) … +5 (headstock)). [position, lookAt]
const POSES: [number[], number[]][] = [
  [[-3.0, -0.9, 5.4], [-2.6, 0, 0]], // About: body
  [[1.0, -1.6, 4.8], [1.4, 0, 0]],   // Skills: neck
  [[2.0, -1.2, 4.0], [2.0, 0, 0]],   // Projects: lower frets
  [[2.4, -0.9, 3.8], [2.4, 0, 0]],   // Experience
  [[-1.9, -1.1, 4.8], [-1.9, 0, 0]], // Leadership: pickups
  [[4.1, -0.9, 4.0], [4.1, 0, 0]],   // Contact: headstock
]


interface Props {
  sections: Section[]
  edition: EditionName
  onEdition: (e: EditionName) => void
  view: View
  onView: (v: View) => void
  section: number | null
  item: number | null
  stage: boolean
  reducedMotion: boolean
  onSelect: (s: number) => void
  onSelectItem: (i: number) => void
}

export default function Scene(props: Props) {
  const [dpr, setDpr] = useState(1.5)
  return (
    <>
    <Canvas
      className="scene"
      dpr={dpr}
      camera={{ fov: FOV, position: [0, -0.5, 12], near: 0.1, far: 100 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      style={{ touchAction: 'none' }}
    >
      <PerformanceMonitor onIncline={() => setDpr(Math.min(2, window.devicePixelRatio))} onDecline={() => setDpr(1)} />
      <AdaptiveDpr pixelated />
      <ambientLight intensity={0.25} />
      <directionalLight position={[3, 4, 6]} intensity={1.6} />
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={3} position={[0, 5, 4]} scale={[12, 2, 1]} />
        <Lightformer form="rect" intensity={1.5} color="#ffd6a8" position={[-6, 0, 3]} rotation-y={Math.PI / 2} scale={[8, 3, 1]} />
        <Lightformer form="rect" intensity={1} color="#a8c8ff" position={[6, -1, 3]} rotation-y={-Math.PI / 2} scale={[8, 2, 1]} />
        <Lightformer form="ring" intensity={2} position={[0, 0, 8]} scale={4} />
      </Environment>
      {props.stage && <StageLights />}
      <Suspense fallback={null}>
        <Rig {...props} />
      </Suspense>
    </Canvas>
    <Loader />
    </>
  )
}

function Rig({ sections, edition, onEdition, view, onView, section, item, reducedMotion, onSelect, onSelectItem }: Props) {
  const { camera, size, gl } = useThree()
  const model = useRef<THREE.Group>(null)
  const free = useRef({ target: new THREE.Vector3(), dist: 10, pointer: new THREE.Vector3() })
  const viewRef = useRef(view)
  viewRef.current = view
  const r3f = useThree()
  if (import.meta.env.DEV) (window as unknown as { __r3f: unknown }).__r3f = r3f // debugging handle, dev builds only
  const look = useRef(new THREE.Vector3())
  const tilt = useRef<THREE.Group>(null)
  const portrait = size.height > size.width
  const sheet = size.width <= 820 // matches the CSS breakpoint where the card becomes a bottom sheet
  const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2))
  const aspect = size.width / size.height

  /** Camera distance that fits a stop's box on screen, whatever the guitar's on-screen angle. */
  const stopPose = (id: StopId) => {
    const g = model.current!
    const st = STOPS[id]
    const target = g.localToWorld(new THREE.Vector3(...st.at))
    const along = g.localToWorld(new THREE.Vector3(st.at[0], st.at[1] + 0.1, st.at[2])).sub(target).normalize()
    const [L, W] = st.half
    const hx = Math.abs(L * along.x) + Math.abs(W * along.y), hy = Math.abs(L * along.y) + Math.abs(W * along.x)
    const d = Math.max(hx / (tan * aspect), hy / tan) * 1.15
    return { target, d, along }
  }
  const overviewDist = () => {
    const [hw, hh] = portrait ? [3.7, 4.4] : sheet ? [5.4, 2.6] : [6.2, 1.9]
    return Math.max(hw / (tan * aspect), hh / tan) * 1.08
  }

  // Listeners are attached once; they read the latest layout through this ref.
  const latest = useRef({ stopPose, overviewDist })
  latest.current = { stopPose, overviewDist }

  // Wheel / trackpad / two-finger pinch: zoom toward the pointer; when it stops, snap to a nearby stop ("sticky").
  useEffect(() => {
    const el = gl.domElement
    const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0)
    let settle = 0
    const { stopPose, overviewDist } = { stopPose: (id: StopId) => latest.current.stopPose(id), overviewDist: () => latest.current.overviewDist() }
    const zoomAt = (clientX: number, clientY: number, factor: number) => {
      const f = free.current
      if (viewRef.current.kind !== 'free') {
        f.target.copy(look.current)
        f.dist = camera.position.distanceTo(look.current)
        onView({ kind: 'free' })
        viewRef.current = { kind: 'free' }
      }
      const r = el.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), camera)
      const hit = ray.ray.intersectPlane(plane, new THREE.Vector3())
      const next = THREE.MathUtils.clamp(f.dist * factor, 0.9, overviewDist() * 1.1)
      if (hit) { f.target.lerp(hit, 1 - next / f.dist); f.pointer.copy(hit) } // keep the point under the pointer roughly still
      f.dist = next
      clearTimeout(settle)
      settle = window.setTimeout(snap, 220)
    }
    const snap = () => {
      const f = free.current
      if (f.dist > overviewDist() * 0.8) { onView({ kind: 'auto' }); return }
      const best = pickStop(f.pointer, f.dist, (Object.keys(STOPS) as StopId[]).map((id) => ({ id, ...stopPose(id) })))
      if (best) onView({ kind: 'stop', id: best }) // otherwise: stay exactly where the visitor zoomed
    }
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      zoomAt(e.clientX, e.clientY, Math.exp(THREE.MathUtils.clamp(dy, -120, 120) * 0.0018))
    }
    // two-finger pinch on touch screens
    const touches = new Map<number, { x: number; y: number }>()
    let pinch = 0
    const tDown = (e: PointerEvent) => { if (e.pointerType === 'touch') touches.set(e.pointerId, { x: e.clientX, y: e.clientY }) }
    const tMove = (e: PointerEvent) => {
      if (!touches.has(e.pointerId)) return
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (touches.size !== 2) return
      const [a, b] = [...touches.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      if (pinch) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, pinch / dist)
      pinch = dist
    }
    const tUp = (e: PointerEvent) => { touches.delete(e.pointerId); if (touches.size < 2) pinch = 0 }
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('pointerdown', tDown)
    window.addEventListener('pointermove', tMove)
    window.addEventListener('pointerup', tUp)
    window.addEventListener('pointercancel', tUp)
    return () => {
      clearTimeout(settle)
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('pointerdown', tDown)
      window.removeEventListener('pointermove', tMove)
      window.removeEventListener('pointerup', tUp)
      window.removeEventListener('pointercancel', tUp)
    }
  }, [camera, gl, onView])

  useFrame((state, dt) => {
    let pos: THREE.Vector3, target: THREE.Vector3
    const legendShift = (d: number) => {
      if (sheet) return 0
      const card = section !== null ? Math.min(420, size.width * 0.38) + 20 : 0
      return (0.5 - (190 + size.width - card) / 2 / size.width) * 2 * d * tan * aspect
    }
    if (view.kind === 'free') {
      const f = free.current
      target = f.target.clone()
      pos = new THREE.Vector3(f.target.x, f.target.y - f.dist * 0.08, f.dist)
    } else if (view.kind === 'stop' && model.current) {
      const { target: t, d } = stopPose(view.id)
      const dx = legendShift(d), dy = sheet && section !== null ? -d * tan * 0.5 : 0
      target = t.clone().add(new THREE.Vector3(dx, dy, 0))
      pos = new THREE.Vector3(target.x, target.y - d * 0.12, d)
    } else if (section === null || portrait) {
      // Fit the whole guitar: horizontally on desktop, diagonally (group is rotated) on portrait.
      const [hw, hh] = portrait ? [3.7, 4.4] : sheet ? [5.4, 2.6] : [6.2, 1.9]
      const d = Math.max(hw / (tan * aspect), hh / tan) * 1.08 * (section !== null ? 1.25 : 1)
      // Narrow layouts: string buttons / card sheet cover the bottom, so lift the guitar. Wide: legend on the left, push it right.
      const dy = sheet ? -d * tan * (section !== null ? 0.5 : 0.18) : 0
      const dx = sheet ? 0 : -0.8
      target = new THREE.Vector3(dx, dy, 0)
      pos = new THREE.Vector3(dx, dy - d * 0.08, d)
    } else {
      let [p, l] = POSES[section]
      const items = sections[section].items.length
      if (items) {
        // Frame the content frets, however many items there are.
        const xs = FRET_SLOTS.slice(0, items).map((f) => (fingerY(f) - CENTER) * SCALE)
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2
        const freeFrac = sheet ? 0.9 : 0.36 // share of the screen width not covered by legend/card
        const d = Math.max(3.8, ((Math.max(...xs) - Math.min(...xs) + 1.2) / (freeFrac * 2 * tan * aspect)))
        p = [cx, -d * 0.3, d * 0.95]
        l = [cx, 0, 0]
      }
      const dist = Math.hypot(p[0] - l[0], p[1] - l[1], p[2] - l[2])
      // Wide: legend on the left, card on the right -> centre the guitar in the gap. Narrow: card sheet at the bottom, lift it.
      const legend = 190, card = Math.min(420, size.width * 0.38) + 20
      const freeCenter = (legend + size.width - card) / 2 / size.width
      const [dx, dy] = sheet ? [0, -dist * tan * 0.5] : [(0.5 - freeCenter) * 2 * dist * tan * aspect, 0]
      pos = new THREE.Vector3(p[0] + dx, p[1] + dy, p[2])
      target = new THREE.Vector3(l[0] + dx, l[1] + dy, l[2])
    }
    const k = reducedMotion ? 1 : 1 - Math.exp(-2.6 * dt)
    camera.position.lerp(pos, k)
    look.current.lerp(target, k)
    camera.lookAt(look.current)
    // gentle pointer parallax
    if (tilt.current && !reducedMotion) {
      tilt.current.rotation.x = THREE.MathUtils.damp(tilt.current.rotation.x, -state.pointer.y * 0.05, 3, dt)
      tilt.current.rotation.y = THREE.MathUtils.damp(tilt.current.rotation.y, state.pointer.x * 0.06, 3, dt)
    }
  })

  return (
    <group ref={tilt}>
      <Float enabled={!reducedMotion} speed={1.2} rotationIntensity={0.08} floatIntensity={0.15} floatingRange={[-0.05, 0.05]}>
        <group rotation={[0, 0, portrait ? -Math.PI / 2 + 0.95 : -Math.PI / 2]}>
          <group ref={model} position={[0, -CENTER * SCALE, 0]} scale={SCALE}>
            <Guitar
              sections={sections} edition={edition} onEdition={onEdition}
              showControls={view.kind === 'stop' && view.id === 'controls'}
              section={section} item={item} reducedMotion={reducedMotion} onSelect={onSelect} onSelectItem={onSelectItem}
            />
          </group>
        </group>
      </Float>
    </group>
  )
}

function StageLights() {
  const spot = useRef<THREE.SpotLight>(null)
  useFrame(({ clock }) => {
    if (spot.current) spot.current.position.x = Math.sin(clock.elapsedTime * 0.8) * 6
  })
  return (
    <>
      <spotLight ref={spot} position={[0, 6, 6]} angle={0.45} penumbra={0.6} intensity={120} color="#ffcf8a" />
      <pointLight position={[-4, -2.5, 1.5]} intensity={18} distance={8} color="#ff4d2e" />
    </>
  )
}

function Loader() {
  const { progress, active } = useProgress()
  const [gone, setGone] = useState(false)
  useEffect(() => { if (!active && progress === 100) setTimeout(() => setGone(true), 600) }, [active, progress])
  if (gone) return null
  return (
    <div className={`loader${!active && progress === 100 ? ' loader--done' : ''}`} role="progressbar" aria-valuenow={Math.round(progress)} aria-label="Loading the guitar">
      <div className="pick">{Math.round(progress)}</div>
      <p>Tuning up…</p>
    </div>
  )
}
