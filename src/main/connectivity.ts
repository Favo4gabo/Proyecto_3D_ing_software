import { net } from 'electron'
import type { MoyaConnectivityState } from '../renderer/src/shared/types'

/**
 * Monitor de conectividad Offline-First.
 *
 * - No lanza errores ni muestra diálogos si no hay red: solo actualiza el estado.
 * - `net.isOnline()` detecta interfaz de red; una comprobación HTTP ligera contra
 *   OpenRouter confirma que hay Internet real (sin consumir la API key).
 * - Se sondea cada 25 s. El Visor, capas, cortes, gestos y voz funcionan sin red.
 */
const CHECK_URL = 'https://openrouter.ai/api/v1/models'
const POLL_INTERVAL_MS = 25_000
const CHECK_TIMEOUT_MS = 4_000

type ConnectivityListener = (state: MoyaConnectivityState) => void

export class ConnectivityMonitor {
  private state: MoyaConnectivityState
  private timer: NodeJS.Timeout | null = null
  private listeners = new Set<ConnectivityListener>()
  private checking = false

  constructor() {
    let online = true
    try {
      online = net.isOnline()
    } catch {
      online = true
    }
    this.state = { online, checkedAt: Date.now() }
  }

  start(): void {
    if (this.timer) return
    void this.check()
    this.timer = setInterval(() => {
      void this.check()
    }, POLL_INTERVAL_MS)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  getState(): MoyaConnectivityState {
    return this.state
  }

  onChange(listener: ConnectivityListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  async check(): Promise<MoyaConnectivityState> {
    if (this.checking) return this.state
    this.checking = true
    let online = false

    try {
      if (net.isOnline()) {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS)
        try {
          const response = await net.fetch(CHECK_URL, {
            method: 'GET',
            signal: controller.signal,
            cache: 'no-store'
          })
          // Cualquier respuesta HTTP (200, 401, etc.) implica conectividad real.
          online = response.status > 0
          void response.body?.cancel().catch(() => undefined)
        } finally {
          clearTimeout(timeout)
        }
      }
    } catch {
      // Sin red, DNS caído, timeout o firewall: modo offline silencioso.
      online = false
    } finally {
      this.checking = false
    }

    const next: MoyaConnectivityState = { online, checkedAt: Date.now() }
    const changed = next.online !== this.state.online
    this.state = next
    if (changed) {
      for (const listener of this.listeners) {
        try {
          listener(next)
        } catch {
          // Un listener roto no debe afectar al monitor.
        }
      }
    }
    return next
  }
}
