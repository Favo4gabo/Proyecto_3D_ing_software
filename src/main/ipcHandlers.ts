import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { promises as fs } from 'node:fs'
import { basename, extname } from 'node:path'
import {
  IPC_CHANNELS,
  MODEL_EXTENSIONS,
  type AppInfo,
  type MoyaConnectivityState,
  type OpenModelFilesResult,
  type SelectedModelFile,
  type SystemMetrics
} from '../renderer/src/shared/types'
import type { ConnectivityMonitor } from './connectivity'

/** Límites defensivos para proteger el presupuesto de RAM en equipos de 12 GB. */
const MAX_FILE_BYTES = 200 * 1024 * 1024
const MAX_TOTAL_BYTES = 300 * 1024 * 1024
const MAX_FILES = 24

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function formatMB(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`
}

export function registerIpcHandlers(connectivity: ConnectivityMonitor): void {
  ipcMain.handle(IPC_CHANNELS.openModelFiles, async (event): Promise<OpenModelFilesResult> => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return { canceled: true, files: [] }

    try {
      const result = await dialog.showOpenDialog(win, {
        title: 'Abrir modelo 3D',
        buttonLabel: 'Abrir modelo',
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: 'Modelos 3D y recursos', extensions: [...MODEL_EXTENSIONS] },
          { name: 'Todos los archivos', extensions: ['*'] }
        ]
      })

      if (result.canceled || result.filePaths.length === 0) {
        return { canceled: true, files: [] }
      }

      if (result.filePaths.length > MAX_FILES) {
        return {
          canceled: false,
          files: [],
          error: `Seleccionaste demasiados archivos (máximo ${MAX_FILES}).`
        }
      }

      const files: SelectedModelFile[] = []
      let totalBytes = 0

      for (const filePath of result.filePaths) {
        const stat = await fs.stat(filePath)
        if (!stat.isFile()) continue

        if (stat.size > MAX_FILE_BYTES) {
          return {
            canceled: false,
            files: [],
            error: `«${basename(filePath)}» supera el límite de ${formatMB(MAX_FILE_BYTES)} por archivo.`
          }
        }

        totalBytes += stat.size
        if (totalBytes > MAX_TOTAL_BYTES) {
          return {
            canceled: false,
            files: [],
            error: `La selección supera el límite de ${formatMB(MAX_TOTAL_BYTES)} en total.`
          }
        }

        const buffer = await fs.readFile(filePath)
        files.push({
          name: basename(filePath),
          ext: extname(filePath).slice(1).toLowerCase(),
          size: buffer.length,
          data: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
        })
      }

      return { canceled: false, files }
    } catch (error) {
      return {
        canceled: false,
        files: [],
        error: `No se pudieron leer los archivos: ${toErrorMessage(error)}`
      }
    }
  })

  ipcMain.handle(IPC_CHANNELS.connectivityGet, (): MoyaConnectivityState => {
    return connectivity.getState()
  })

  ipcMain.handle(IPC_CHANNELS.appInfo, (): AppInfo => {
    return {
      version: app.getVersion(),
      platform: process.platform,
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      isPackaged: app.isPackaged
    }
  })

  ipcMain.handle(IPC_CHANNELS.metricsGet, (): SystemMetrics => {
    let workingSetKB = 0
    let cpuPercent = 0
    let processCount = 0

    try {
      const metrics = app.getAppMetrics()
      processCount = metrics.length
      for (const metric of metrics) {
        workingSetKB += metric.memory.workingSetSize ?? 0
        cpuPercent += metric.cpu.percentCPUUsage ?? 0
      }
    } catch {
      return { ramMB: 0, cpuPercent: 0, processCount: 0 }
    }

    return {
      ramMB: Math.round((workingSetKB / 1024) * 10) / 10,
      cpuPercent: Math.round(cpuPercent * 10) / 10,
      processCount
    }
  })
}
