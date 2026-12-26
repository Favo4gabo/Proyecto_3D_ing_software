import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import {
  IPC_CHANNELS,
  type AppInfo,
  type MoyaAPI,
  type MoyaConnectivityState,
  type OpenModelFilesResult,
  type SystemMetrics
} from '../renderer/src/shared/types'

/**
 * Puente seguro Main <-> Renderer.
 * Se expone únicamente una API mínima y tipada; nunca `ipcRenderer`, `fs` ni `process`.
 */
const api: MoyaAPI = {
  openModelFiles: (): Promise<OpenModelFilesResult> => {
    return ipcRenderer.invoke(IPC_CHANNELS.openModelFiles)
  },

  getConnectivity: (): Promise<MoyaConnectivityState> => {
    return ipcRenderer.invoke(IPC_CHANNELS.connectivityGet)
  },

  onConnectivityChanged: (callback: (state: MoyaConnectivityState) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, state: MoyaConnectivityState): void => {
      callback(state)
    }
    ipcRenderer.on(IPC_CHANNELS.connectivityChanged, listener)
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.connectivityChanged, listener)
    }
  },

  getAppInfo: (): Promise<AppInfo> => {
    return ipcRenderer.invoke(IPC_CHANNELS.appInfo)
  },

  getMetrics: (): Promise<SystemMetrics> => {
    return ipcRenderer.invoke(IPC_CHANNELS.metricsGet)
  }
}

contextBridge.exposeInMainWorld('moyaAPI', api)
