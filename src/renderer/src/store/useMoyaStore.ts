import { create } from 'zustand'
import {
  DEFAULT_CLIP_STATE,
  type ClipState,
  type MoyaStore,
  type MoyaStoreState,
  type PartMeta,
  type SystemMetrics,
  type Vec3
} from '../shared/types'
import { CLIP_GAP_LIMIT, CLIP_OFFSET_LIMIT } from '../engine/DualClipManager'
import { EXPLODE_MAX_FACTOR } from '../engine/ExplodeManager'

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function normalizeNormal(normal: Vec3): Vec3 {
  if (!Array.isArray(normal) || normal.length < 3) return [1, 0, 0]
  const [x, y, z] = normal
  if (![x, y, z].every((value) => Number.isFinite(value))) return [1, 0, 0]
  const length = Math.hypot(x, y, z)
  if (length < 1e-8) return [1, 0, 0]
  return [x / length, y / length, z / length]
}

export function createInitialMoyaState(): MoyaStoreState {
  return {
    model: null,
    loading: false,
    loadError: null,
    selectedPartId: null,
    transformMode: 'translate',
    gestureAxis: 'free',
    explodeFactor: 0,
    clip: {
      ...DEFAULT_CLIP_STATE,
      normal: [...DEFAULT_CLIP_STATE.normal] as Vec3
    },
    viewerStats: {
      fps: 0,
      triangles: 0,
      drawCalls: 0,
      geometries: 0,
      textures: 0
    },
    systemMetrics: {
      ramMB: 0,
      cpuPercent: 0,
      processCount: 0
    },
    online: true,
    connectivityCheckedAt: null,
    lastGesture: null,
    cameraResetTick: 0,
    modalAyuda: false,
    modoPractica: false,
    pasoGesto: 'apuntar',
    siluetaVisible: 'guia',
    biometriaEstado: 'expandido',
    camaraPausada: false,
    modelSource: 'none'
  }
}

export const useMoyaStore = create<MoyaStore>()((set, get) => ({
  ...createInitialMoyaState(),

  setModel: (model) => {
    set({
      model,
      loading: false,
      selectedPartId: null,
      explodeFactor: 0,
      lastGesture: null,
      loadError: model ? null : get().loadError
    })
  },

  setLoading: (loading, error = null) => {
    set({ loading, loadError: error })
  },

  clearLoadError: () => {
    set({ loadError: null })
  },

  setSelectedPart: (id) => {
    const model = get().model
    if (id !== null && !model?.parts.some((part) => part.id === id)) return
    if (get().selectedPartId === id) return
    set({ selectedPartId: id })
  },

  setTransformMode: (mode) => {
    if (get().transformMode === mode) return
    set({ transformMode: mode })
  },

  setGestureAxis: (axis) => {
    if (get().gestureAxis === axis) return
    set({ gestureAxis: axis })
  },

  setExplodeFactor: (factor) => {
    if (!Number.isFinite(factor)) return
    const next = clamp(factor, 0, EXPLODE_MAX_FACTOR)
    if (Math.abs(next - get().explodeFactor) < 1e-6) return
    set({ explodeFactor: next })
  },

  updatePartTransform: (id, transform) => {
    set((state) => {
      if (!state.model) return state
      const index = state.model.parts.findIndex((part) => part.id === id)
      if (index < 0) return state
      const parts = state.model.parts.slice()
      const current = parts[index]!
      parts[index] = {
        ...current,
        transform: {
          position: [transform.position[0], transform.position[1], transform.position[2]],
          rotation: [transform.rotation[0], transform.rotation[1], transform.rotation[2]],
          scale: [transform.scale[0], transform.scale[1], transform.scale[2]]
        }
      }
      return { model: { ...state.model, parts } }
    })
  },

  updatePartState: (id, patch) => {
    set((state) => {
      if (!state.model) return state
      const index = state.model.parts.findIndex((part) => part.id === id)
      if (index < 0) return state
      const current = state.model.parts[index]!
      const updated: PartMeta = { ...current }

      if (patch.visible !== undefined) updated.visible = Boolean(patch.visible)
      if (patch.opacity !== undefined && Number.isFinite(patch.opacity)) {
        updated.opacity = clamp(patch.opacity, 0, 1)
      }
      if (patch.color !== undefined && /^#[0-9a-fA-F]{6}$/.test(patch.color)) {
        updated.color = patch.color.toLowerCase()
      }

      const parts = state.model.parts.slice()
      parts[index] = updated
      return { model: { ...state.model, parts } }
    })
  },

  setAllPartsVisible: (visible) => {
    set((state) => {
      if (!state.model) return state
      const parts = state.model.parts.map((part) => ({ ...part, visible }))
      return { model: { ...state.model, parts } }
    })
  },

  setClip: (patch) => {
    set((state) => {
      const base = state.clip
      const normal = normalizeNormal(patch.normal ?? base.normal)
      const offset = clamp(patch.offset ?? base.offset, -CLIP_OFFSET_LIMIT, CLIP_OFFSET_LIMIT)
      const gap = clamp(patch.gap ?? base.gap, 0, CLIP_GAP_LIMIT)
      const next: ClipState = {
        enabled: patch.enabled ?? base.enabled,
        showHalfA: patch.showHalfA ?? base.showHalfA,
        showHalfB: patch.showHalfB ?? base.showHalfB,
        mode: '2A',
        normal,
        offset: Number.isFinite(offset) ? offset : base.offset,
        gap: Number.isFinite(gap) ? gap : base.gap
      }
      return { clip: next }
    })
  },

  setViewerStats: (patch) => {
    set((state) => ({ viewerStats: { ...state.viewerStats, ...patch } }))
  },

  setSystemMetrics: (metrics: SystemMetrics) => {
    set({
      systemMetrics: {
        ramMB: Number.isFinite(metrics.ramMB) ? metrics.ramMB : 0,
        cpuPercent: Number.isFinite(metrics.cpuPercent) ? metrics.cpuPercent : 0,
        processCount: Number.isFinite(metrics.processCount)
          ? Math.max(0, Math.floor(metrics.processCount))
          : 0
      }
    })
  },

  setOnline: (online, checkedAt) => {
    set({ online, connectivityCheckedAt: checkedAt })
  },

  setLastGesture: (gesture) => {
    set({ lastGesture: gesture })
  },

  requestCameraReset: () => {
    set((state) => ({ cameraResetTick: state.cameraResetTick + 1 }))
  },

  setModalAyuda: (modalAyuda) => {
    if (get().modalAyuda === modalAyuda) return
    set({ modalAyuda })
  },

  setModoPractica: (modoPractica) => {
    if (get().modoPractica === modoPractica) return
    set(
      modoPractica
        ? { modoPractica, modalAyuda: false, pasoGesto: 'apuntar', biometriaEstado: 'expandido' }
        : { modoPractica }
    )
  },

  setPasoGesto: (pasoGesto) => {
    if (get().pasoGesto === pasoGesto) return
    set({ pasoGesto })
  },

  setSiluetaVisible: (siluetaVisible) => {
    if (get().siluetaVisible === siluetaVisible) return
    set({ siluetaVisible })
  },

  setBiometriaEstado: (biometriaEstado) => {
    if (get().biometriaEstado === biometriaEstado) return
    set({ biometriaEstado })
  },

  setCamaraPausada: (camaraPausada) => {
    if (get().camaraPausada === camaraPausada) return
    set({ camaraPausada })
  },

  setModelSource: (modelSource) => {
    if (get().modelSource === modelSource) return
    set({
      modelSource,
      ...(modelSource === 'user' || modelSource === 'none' ? { modoPractica: false } : {})
    })
  }
}))
