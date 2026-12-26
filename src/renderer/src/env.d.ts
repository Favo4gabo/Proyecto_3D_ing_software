import type { MoyaAPI } from './shared/types'

declare global {
  interface Window {
    /** API segura expuesta por el preload (contextBridge). */
    moyaAPI: MoyaAPI
  }
}

export {}
