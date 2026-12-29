import type {
  HandObservation,
  LandmarkPoint
} from '../../src/renderer/src/vision/GestureEngine'

export type HandMode = 'open' | 'pinch' | 'fist' | 'peace'

type Offset = readonly [number, number]

/**
 * Landmarks sintéticos (21 puntos, coordenadas normalizadas de cámara) para probar
 * el GestureEngine sin cámara ni MediaPipe. La escala de mano (muñeca 0 → MCP medio 9)
 * es 0.25 en unidades normalizadas verticales.
 */
const OPEN: Record<number, Offset> = {
  0: [0, 0.3],
  1: [-0.08, 0.12],
  2: [-0.16, 0.06],
  3: [-0.24, 0.0],
  4: [-0.3, -0.02],
  5: [-0.09, 0.06],
  6: [-0.11, -0.06],
  7: [-0.12, -0.16],
  8: [-0.13, -0.25],
  9: [0, 0.05],
  10: [0, -0.08],
  11: [0, -0.19],
  12: [0, -0.29],
  13: [0.09, 0.06],
  14: [0.09, -0.06],
  15: [0.09, -0.16],
  16: [0.09, -0.25],
  17: [0.17, 0.08],
  18: [0.17, -0.03],
  19: [0.17, -0.12],
  20: [0.17, -0.2]
}

const FIST: Record<number, Offset> = {
  ...OPEN,
  1: [-0.06, 0.13],
  2: [0.0, 0.14],
  3: [0.07, 0.14],
  4: [0.13, 0.13],
  5: [-0.09, 0.06],
  6: [-0.09, 0.1],
  7: [-0.09, 0.14],
  8: [-0.09, 0.17],
  9: [0, 0.05],
  10: [0, 0.1],
  11: [0, 0.13],
  12: [0, 0.16],
  13: [0.09, 0.06],
  14: [0.09, 0.1],
  15: [0.09, 0.14],
  16: [0.09, 0.17],
  17: [0.17, 0.08],
  18: [0.17, 0.12],
  19: [0.17, 0.15],
  20: [0.17, 0.18]
}

/** Pinza: pulgar e índice a 0.02 en X (~0.027 unidades métricas, ratio ~0.107). */
const PINCH: Record<number, Offset> = {
  ...OPEN,
  1: [-0.08, 0.12],
  2: [-0.05, 0.0],
  3: [-0.04, -0.15],
  4: [-0.11, -0.25]
}

/** Señal de paz (✌️): índice y medio extendidos, anular y meñique doblados. */
const PEACE: Record<number, Offset> = {
  ...OPEN,
  1: [-0.06, 0.13],
  2: [0.0, 0.14],
  3: [0.05, 0.14],
  4: [0.09, 0.13],
  13: [0.09, 0.06],
  14: [0.09, 0.1],
  15: [0.09, 0.14],
  16: [0.09, 0.17],
  17: [0.17, 0.08],
  18: [0.17, 0.12],
  19: [0.17, 0.15],
  20: [0.17, 0.18]
}

export interface HandOptions {
  id?: string
  cx?: number
  cy?: number
  mode?: HandMode
  confidence?: number
  /** Rotación 2D en radianes alrededor del centro para simular mano inclinada (cuchilla). */
  tiltRad?: number
}

export function makeHand(options: HandOptions = {}): HandObservation {
  const {
    id = 'Right',
    cx = 0.5,
    cy = 0.55,
    mode = 'open',
    confidence = 0.95,
    tiltRad = 0
  } = options
  const table =
    mode === 'pinch' ? PINCH : mode === 'fist' ? FIST : mode === 'peace' ? PEACE : OPEN
  const cos = Math.cos(tiltRad)
  const sin = Math.sin(tiltRad)
  const landmarks: LandmarkPoint[] = []
  for (let index = 0; index < 21; index += 1) {
    const offset = table[index]!
    const rx = tiltRad === 0 ? offset[0] : offset[0] * cos - offset[1] * sin
    const ry = tiltRad === 0 ? offset[1] : offset[0] * sin + offset[1] * cos
    landmarks.push({ x: cx + rx, y: cy + ry, z: 0 })
  }
  return { handId: id, handedness: id.startsWith('Left') ? 'Left' : 'Right', landmarks, confidence }
}
