/**
 * Filtro One Euro (1€) para señales de seguimiento (posición de mano, pinza, etc.).
 *
 * Referencia: Casiez, Roussel y Vogel — "1€ Filter: A Simple Speed-based Low-pass
 * Filter for Noisy Input in Interactive Systems" (CHI 2012). Es un filtro adaptativo:
 * suaviza mucho cuando la mano está casi quieta (minCutoff bajo) y responde rápido
 * cuando se mueve (beta añade cutoff proporcional a la velocidad).
 *
 * Implementación pura, sin dependencias, apta para tests unitarios y para el
 * hilo de captura de landmarks.
 */
export interface OneEuroConfig {
  /** Frecuencia de corte mínima en Hz (suavizado en reposo). */
  minCutoff: number
  /** Sensibilidad a la velocidad: más alto = menos retardo al moverse rápido. */
  beta: number
  /** Frecuencia de corte del estimador de derivada (Hz). */
  dCutoff: number
  /** Frecuencia nominal si el timestamp no avanza (Hz). */
  freq: number
}

export const DEFAULT_ONE_EURO_CONFIG: OneEuroConfig = {
  minCutoff: 1.6,
  beta: 0.035,
  dCutoff: 1.0,
  freq: 60
}

export const VEC2_ONE_EURO_CONFIG: OneEuroConfig = {
  minCutoff: 2.2,
  beta: 0.18,
  dCutoff: 1.0,
  freq: 60
}

function alphaFor(cutoffHz: number, dtSeconds: number): number {
  const safeCutoff = Math.max(1e-4, cutoffHz)
  const tau = 1 / (2 * Math.PI * safeCutoff)
  return 1 / (1 + tau / Math.max(dtSeconds, 1e-6))
}

class LowPassFilter {
  private y: number | null = null

  filter(value: number, alpha: number): number {
    if (this.y === null) {
      this.y = value
      return value
    }
    const a = Math.min(1, Math.max(0, alpha))
    this.y = a * value + (1 - a) * this.y
    return this.y
  }

  reset(): void {
    this.y = null
  }
}

export class OneEuroFilter {
  private readonly config: OneEuroConfig
  private readonly xFilter = new LowPassFilter()
  private readonly dxFilter = new LowPassFilter()
  private previousRaw: number | null = null
  private previousTimestamp: number | null = null
  private previousFiltered = 0

  constructor(config: Partial<OneEuroConfig> = {}) {
    this.config = { ...DEFAULT_ONE_EURO_CONFIG, ...config }
  }

  /** Devuelve la señal filtrada. `timestampMs` debe ser monótono (performance.now()). */
  filter(value: number, timestampMs: number): number {
    if (!Number.isFinite(value)) return this.previousFiltered

    const { minCutoff, beta, dCutoff, freq } = this.config

    if (this.previousRaw === null || this.previousTimestamp === null) {
      this.previousRaw = value
      this.previousTimestamp = timestampMs
      // Inicializa ambos filtros en el primer valor (alpha = 1).
      this.xFilter.filter(value, 1)
      this.dxFilter.filter(0, 1)
      this.previousFiltered = value
      return value
    }

    const rawDt = (timestampMs - this.previousTimestamp) / 1000
    const dt = rawDt > 1e-4 ? Math.min(rawDt, 0.25) : 1 / Math.max(1, freq)
    const rate = 1 / dt

    const derivative = ((value - this.previousRaw) * rate)
    const filteredDerivative = this.dxFilter.filter(derivative, alphaFor(dCutoff, dt))
    const cutoff = minCutoff + beta * Math.abs(filteredDerivative)
    const filtered = this.xFilter.filter(value, alphaFor(cutoff, dt))

    this.previousRaw = value
    this.previousTimestamp = timestampMs
    this.previousFiltered = filtered
    return filtered
  }

  get last(): number {
    return this.previousFiltered
  }

  reset(): void {
    this.xFilter.reset()
    this.dxFilter.reset()
    this.previousRaw = null
    this.previousTimestamp = null
    this.previousFiltered = 0
  }
}

/** Filtro One Euro para un punto 2D normalizado ([x, y]). */
export class Vec2OneEuroFilter {
  private readonly fx: OneEuroFilter
  private readonly fy: OneEuroFilter

  constructor(config: Partial<OneEuroConfig> = {}) {
    const resolved: Partial<OneEuroConfig> = { ...VEC2_ONE_EURO_CONFIG, ...config }
    this.fx = new OneEuroFilter(resolved)
    this.fy = new OneEuroFilter(resolved)
  }

  filter(value: [number, number], timestampMs: number): [number, number] {
    return [this.fx.filter(value[0], timestampMs), this.fy.filter(value[1], timestampMs)]
  }

  get last(): [number, number] {
    return [this.fx.last, this.fy.last]
  }

  reset(): void {
    this.fx.reset()
    this.fy.reset()
  }
}
