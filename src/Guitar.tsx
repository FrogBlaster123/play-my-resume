import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { useGLTF, Html } from '@react-three/drei'
import * as THREE from 'three'
import dims from './guitar-dims.json'
import { FRET_SLOTS, RING_TAU, onPluck, pluck } from './audio'
import { SECTIONS } from './sections'

const MODEL_URL = '/models/sg.glb'
useGLTF.preload(MODEL_URL)

const RADII = [0.00062, 0.00052, 0.00044, 0.00036, 0.00028, 0.00024] // low E -> high e (model meters, slightly exaggerated)
const OMEGA = [38, 42, 46, 50, 54, 58] // visual wobble rad/s (real pitch would alias at 60fps)
const span = dims.nutY - dims.bridgeY

const fretY = (f: number) => (f === 0 ? dims.nutY : dims.frets[f - 1])
/** Where a finger sits for fret f: halfway between the previous fret (or nut) and fret f. */
export const fingerY = (f: number) => (fretY(f - 1) + fretY(f)) / 2
function pointOnString(s: number, y: number, lift = 0) {
  const a = new THREE.Vector3(...dims.strings[s].bridge), b = new THREE.Vector3(...dims.strings[s].nut)
  return a.lerp(b, (y - dims.bridgeY) / span).add(new THREE.Vector3(0, 0, lift))
}

// Pointer drag across strings = strum. Touching one string = select its section.
const drag = { down: false, touched: new Set<number>(), hitZones: [] as (THREE.Mesh | null)[] }

interface Props {
  section: number | null
  item: number | null
  reducedMotion: boolean
  onSelect: (s: number) => void
  onSelectItem: (i: number) => void
}

export function Guitar({ section, item, reducedMotion, onSelect, onSelectItem }: Props) {
  const { scene } = useGLTF(MODEL_URL)
  useMemo(() => scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined
    if (m) m.envMapIntensity = 1.2
  }), [scene])

  const { camera, raycaster, gl } = useThree()
  useEffect(() => {
    const el = gl.domElement
    const last = new THREE.Vector2()
    const ndc = (e: PointerEvent, out: THREE.Vector2) => {
      const r = el.getBoundingClientRect()
      return out.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    }
    // Capture phase: runs before R3F's canvas handlers, so a drag that starts above the strings still strums.
    const down = (e: PointerEvent) => { drag.down = true; drag.touched = new Set(); ndc(e, last) }
    // Sweep the whole segment since the last event: a fast flick moves several strings per frame.
    const cur = new THREE.Vector2(), p = new THREE.Vector2()
    const move = (e: PointerEvent) => {
      if (!drag.down) return
      ndc(e, cur)
      const steps = Math.min(64, Math.ceil(cur.distanceTo(last) * el.clientHeight / 2))
      const hits = drag.hitZones.filter(Boolean) as THREE.Object3D[]
      for (let i = 1; i <= steps; i++) {
        raycaster.setFromCamera(p.lerpVectors(last, cur, i / steps), camera)
        for (const h of raycaster.intersectObjects(hits, false)) {
          const s = h.object.userData.string as number
          if (!drag.touched.has(s)) { drag.touched.add(s); pluck(s, 0, 0, 0.8) }
        }
      }
      last.copy(cur)
    }
    const up = () => {
      if (drag.down && drag.touched.size === 1) onSelect([...drag.touched][0])
      drag.down = false
      drag.touched.clear()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [onSelect, camera, raycaster, gl])

  return (
    <group>
      <primitive object={scene} />
      {dims.strings.map((_, s) => <GuitarString key={s} s={s} active={section === s} reducedMotion={reducedMotion} />)}
      {section !== null && SECTIONS[section].items.map((it, i) => (
        <FretDot key={`${section}-${i}`} s={section} index={i} title={it.title} selected={item === i} onSelectItem={onSelectItem} />
      ))}
    </group>
  )
}

function GuitarString({ s, active, reducedMotion }: { s: number; active: boolean; reducedMotion: boolean }) {
  const { bridge, nut } = dims.strings[s]
  const [hover, setHover] = useState(false)
  const { pos, quat, len } = useMemo(() => {
    const a = new THREE.Vector3(...bridge), b = new THREE.Vector3(...nut)
    const dir = b.clone().sub(a)
    return {
      pos: a.clone().add(b).multiplyScalar(0.5),
      quat: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()),
      len: dir.length(),
    }
  }, [bridge, nut])

  const uniforms = useMemo(() => ({ uAmp: { value: 0 }, uPhase: { value: 0 }, uFretU: { value: 1 }, uLen: { value: len } }), [len])
  const material = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ color: s < 3 ? '#cfc6b8' : '#e4e4e4', metalness: 1, roughness: 0.28 })
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uAmp, uPhase, uFretU, uLen;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float u = position.y / uLen + 0.5;           // 0 at bridge, 1 at nut
          float env = u < uFretU ? sin(PI * clamp(u / uFretU, 0.0, 1.0)) : 0.0;
          transformed.x += uAmp * env * sin(uPhase);
          transformed.z += uAmp * 0.35 * env * cos(uPhase * 1.31);`)
    }
    return m
  }, [s, uniforms])

  const ring = useRef({ t0: -100, amp: 0, phase: 0 })
  useEffect(() => onPluck((ps, fret) => {
    if (ps !== s) return
    ring.current.t0 = performance.now() / 1000
    ring.current.amp = (reducedMotion ? 0.0003 : 0.0013) * (1 - s * 0.08)
    uniforms.uFretU.value = (fretY(fret) - dims.bridgeY) / span
  }), [s, uniforms, reducedMotion])

  useFrame((_, dt) => {
    const r = ring.current
    const age = performance.now() / 1000 - r.t0
    uniforms.uAmp.value = r.amp * Math.exp(-age / RING_TAU)
    r.phase += dt * OMEGA[s]
    uniforms.uPhase.value = r.phase
    material.emissive.set(active || hover ? '#ff9b5a' : '#000000')
    material.emissiveIntensity = active ? 0.55 : hover ? 0.3 : 0
  })

  const enter = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    setHover(true)
    document.body.style.cursor = 'pointer'
  }
  const leave = () => { setHover(false); document.body.style.cursor = '' }
  const down = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    if (drag.touched.has(s)) return // already plucked by the sweep
    drag.touched.add(s)
    pluck(s)
  }

  return (
    <group position={pos} quaternion={quat}>
      <mesh material={material}>
        <cylinderGeometry args={[RADII[s], RADII[s], len, 8, 64, true]} />
      </mesh>
      {/* wide invisible hit zone so strings are easy to hit */}
      <mesh ref={(m) => { drag.hitZones[s] = m }} userData={{ string: s }} onPointerDown={down} onPointerEnter={enter} onPointerLeave={leave}>
        <cylinderGeometry args={[0.0029, 0.0029, len, 6, 1]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  )
}

function FretDot({ s, index, title, selected, onSelectItem }: { s: number; index: number; title: string; selected: boolean; onSelectItem: (i: number) => void }) {
  const fret = FRET_SLOTS[index]
  const position = useMemo(() => pointOnString(s, fingerY(fret), 0.0035), [s, fret])
  const [hover, setHover] = useState(false)
  const mesh = useRef<THREE.Mesh>(null)
  const flash = useRef(-100)
  useEffect(() => onPluck((ps, f) => { if (ps === s && f === fret) flash.current = performance.now() / 1000 }), [s, fret])
  useFrame(() => {
    const k = Math.exp(-(performance.now() / 1000 - flash.current) * 5)
    mesh.current?.scale.setScalar((selected ? 1.35 : hover ? 1.2 : 1) * (1 + 0.8 * k))
  })
  return (
    <mesh
      ref={mesh}
      position={position}
      onPointerDown={(e) => { e.stopPropagation(); pluck(s, fret); onSelectItem(index) }}
      onPointerEnter={(e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = 'pointer' }}
      onPointerLeave={() => { setHover(false); document.body.style.cursor = '' }}
    >
      <sphereGeometry args={[0.0026, 16, 12]} />
      <meshStandardMaterial color="#ffd9a0" emissive="#ff8a3d" emissiveIntensity={selected ? 2.4 : 1.4} toneMapped={false} />
      {/* bigger invisible target; events bubble to the parent mesh */}
      <mesh>
        <sphereGeometry args={[0.0065, 8, 6]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {(hover || selected) && (
        <Html center position={[0.012, 0, 0]} className="fret-label" pointerEvents="none" zIndexRange={[10, 0]}>
          <span>fret {fret}</span>{title}
        </Html>
      )}
    </mesh>
  )
}
