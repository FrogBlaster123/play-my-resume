// Kept out of Scene.tsx so the main bundle can list the stops without loading three.js.
// Sticky-zoom stops, in model space (guitar upright, meters). half = [along neck, across neck] in world units.
export type StopId = 'body' | 'fretboard' | 'controls' | 'pegs'
export const STOPS: Record<StopId, { label: string; at: [number, number, number]; half: [number, number] }> = {
  body: { label: 'Body', at: [0, 0.03, 0.02], half: [2.3, 1.8] },
  fretboard: { label: 'Fretboard', at: [0, 0.45, 0.02], half: [2.5, 0.45] },
  controls: { label: 'Controls', at: [0.106, -0.05, 0.03], half: [1.0, 0.75] },
  pegs: { label: 'Pegs', at: [0, 0.765, 0], half: [0.85, 0.5] },
}
export type View = { kind: 'auto' } | { kind: 'free' } | { kind: 'stop'; id: StopId }

type XY = { x: number; y: number }
export interface StopPose { id: StopId; target: XY; along: XY; d: number }

/**
 * Sticky zoom: after zooming stops, snap to the part the pointer is on (the smallest stop box containing it),
 * if the zoom level is in that stop's range. Pointing at empty space, or zooming far deeper than the stop
 * (looking at a detail), returns null: the camera stays where the visitor put it.
 */
export function pickStop(pointer: XY, dist: number, poses: StopPose[]): StopId | null {
  let best: StopId | null = null, bestArea = Infinity
  for (const p of poses) {
    const [L, W] = STOPS[p.id].half
    const dx = pointer.x - p.target.x, dy = pointer.y - p.target.y
    const a = Math.abs(dx * p.along.x + dy * p.along.y), w = Math.abs(-dx * p.along.y + dy * p.along.x)
    if (a <= L && w <= W && dist > p.d * 0.45 && dist < p.d * 2.5 && L * W < bestArea) { best = p.id; bestArea = L * W }
  }
  return best
}
