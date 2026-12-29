import { describe, expect, it } from 'vitest'
import {
  OneEuroFilter,
  Vec2OneEuroFilter
} from '../src/renderer/src/vision/OneEuroFilter'

describe('OneEuroFilter', () => {
  it('devuelve exactamente el primer valor recibido', () => {
    const filter = new OneEuroFilter()
    expect(filter.filter(0.42, 0)).toBe(0.42)
    expect(filter.filter(-3, 33)).not.toBe(-3)
    filter.reset()
    expect(filter.filter(7, 100)).toBe(7)
  })

  it('reduce el ruido de alta frecuencia respecto a la señal cruda', () => {
    const filter = new OneEuroFilter({ minCutoff: 1, beta: 0.01, dCutoff: 1 })
    let rawDeviation = 0
    let filteredDeviation = 0
    for (let i = 0; i < 90; i += 1) {
      const raw = 0.5 + (i % 2 === 0 ? 0.08 : -0.08)
      const filtered = filter.filter(raw, i * 16.67)
      if (i >= 30) {
        rawDeviation += Math.abs(raw - 0.5)
        filteredDeviation += Math.abs(filtered - 0.5)
      }
    }
    expect(filteredDeviation).toBeLessThan(rawDeviation * 0.5)
  })

  it('sigue una rampa con retardo acotado cuando aumenta beta', () => {
    const filter = new OneEuroFilter({ minCutoff: 1.5, beta: 0.6, dCutoff: 1 })
    let filtered = 0
    const rawValues: number[] = []
    for (let i = 0; i <= 60; i += 1) {
      const raw = i * 0.01
      rawValues.push(raw)
      filtered = filter.filter(raw, i * (1000 / 60))
    }
    const raw = rawValues[rawValues.length - 1]!
    expect(filtered).toBeGreaterThan(raw * 0.85)
    expect(filtered).toBeLessThanOrEqual(raw + 1e-9)
  })

  it('ignora valores no finitos y conserva la última salida válida', () => {
    const filter = new OneEuroFilter()
    const first = filter.filter(1, 0)
    const second = filter.filter(2, 16)
    expect(filter.filter(Number.NaN, 32)).toBe(second)
    expect(filter.filter(Number.POSITIVE_INFINITY, 48)).toBe(second)
    expect(filteredClose(filter.filter(3, 64))).toBe(true)
    expect(first).toBe(1)
  })

  it('soporta intervalos de tiempo irregulares y dt = 0 sin producir NaN', () => {
    const filter = new OneEuroFilter()
    filter.filter(0, 0)
    const a = filter.filter(1, 500)
    const b = filter.filter(1, 500)
    const c = filter.filter(0.9, 520)
    for (const value of [a, b, c]) {
      expect(Number.isFinite(value)).toBe(true)
    }
  })
})

describe('Vec2OneEuroFilter', () => {
  it('filtra ambos ejes de forma independiente y expone last', () => {
    const filter = new Vec2OneEuroFilter()
    expect(filter.filter([0.2, 0.8], 0)).toEqual([0.2, 0.8])
    const [x, y] = filter.filter([0.4, 0.6], 33)
    expect(x).toBeGreaterThanOrEqual(0.2)
    expect(x).toBeLessThanOrEqual(0.4)
    expect(y).toBeLessThanOrEqual(0.8)
    expect(y).toBeGreaterThanOrEqual(0.6)
    expect(filter.last[0]).toBeCloseTo(x, 8)
    expect(filter.last[1]).toBeCloseTo(y, 8)
    filter.reset()
    expect(filter.filter([0.9, 0.1], 100)).toEqual([0.9, 0.1])
  })

  it('filtra de forma simetrica los ejes X e Y con configuracion por defecto', () => {
    const filter = new Vec2OneEuroFilter()
    const samples = [0.1, 0.25, 0.42, 0.38, 0.65, 0.9]

    for (let i = 0; i < samples.length; i += 1) {
      const value = samples[i]!
      const [x, y] = filter.filter([value, value], i * 16.67)
      expect(x).toBe(y)
    }
  })
})

function filteredClose(value: number): boolean {
  return Number.isFinite(value) && value > 0 && value < 3
}
