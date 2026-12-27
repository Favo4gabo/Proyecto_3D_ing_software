import { app, BrowserWindow, Menu, protocol, session, shell } from 'electron'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { ConnectivityMonitor } from './connectivity'
import { registerIpcHandlers } from './ipcHandlers'
import { IPC_CHANNELS } from '../renderer/src/shared/types'

// Esquema local `moya://` para servir assets offline (MediaPipe WASM/.task, Draco, modelos)
// sin abrir puertos ni depender de CDNs. Debe registrarse antes de `app.whenReady()`.
const MOYA_SCHEME = 'moya'

protocol.registerSchemesAsPrivileged([
  {
    scheme: MOYA_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
])

const isDev = !app.isPackaged
const connectivity = new ConnectivityMonitor()
let mainWindow: BrowserWindow | null = null

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.obj': 'text/plain; charset=utf-8',
  '.mtl': 'text/plain; charset=utf-8',
  '.dae': 'model/vnd.collada+xml',
  '.stl': 'model/stl',
  '.ktx2': 'image/ktx2'
}

app.setName('MOYA')
if (process.platform === 'win32') {
  app.setAppUserModelId('com.moya.visor3d')
}

function getStaticRoot(): string {
  if (!isDev) {
    // En producción, Vite copia `public/` dentro de `out/renderer`.
    return resolve(__dirname, '../renderer')
  }
  const cwdPublic = resolve(process.cwd(), 'public')
  if (existsSync(cwdPublic)) return cwdPublic
  return resolve(app.getAppPath(), 'public')
}

function getWindowIconPath(): string {
  return isDev
    ? resolve(process.cwd(), 'public', 'brand', 'moya-logo.png')
    : resolve(__dirname, '../renderer/brand/moya-logo.png')
}

async function handleMoyaProtocol(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url)
    const root = getStaticRoot()
    // moya://mediapipe/wasm/x.wasm -> public/mediapipe/wasm/x.wasm
    const relative = decodeURIComponent(`${url.hostname}${url.pathname}`)
    const filePath = normalize(resolve(root, relative))
    const rootPrefix = root.endsWith(sep) ? root : root + sep

    if (filePath !== root && !filePath.startsWith(rootPrefix)) {
      return new Response('Forbidden', { status: 403 })
    }

    const data = await readFile(filePath)
    const mime = MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream'

    return new Response(new Uint8Array(data), {
      status: 200,
      headers: {
        'Content-Type': mime,
        'Content-Length': String(data.byteLength),
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': isDev ? 'no-store' : 'public, max-age=3600'
      }
    })
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code
    return new Response(code === 'ENOENT' ? 'Not Found' : 'Bad Request', {
      status: code === 'ENOENT' ? 404 : 400
    })
  }
}

function configurePermissions(): void {
  const ses = session.defaultSession
  const isTrustedOrigin = (url: string): boolean => {
    if (url.startsWith(`${MOYA_SCHEME}://`) || url.startsWith('file://')) return true
    const devUrl = process.env.ELECTRON_RENDERER_URL
    return Boolean(isDev && devUrl && url.startsWith(devUrl))
  }

  ses.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(permission === 'media' && isTrustedOrigin(webContents.getURL()))
  })

  ses.setPermissionCheckHandler((webContents, permission) => {
    return permission === 'media' && (!webContents || isTrustedOrigin(webContents.getURL()))
  })
}

function loadEnvironment(): void {
  const envPath = isDev ? resolve(process.cwd(), '.env') : join(app.getPath('userData'), '.env')
  try {
    if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
      process.loadEnvFile(envPath)
    }
  } catch {
    // .env es opcional; su ausencia o error no debe impedir el arranque.
  }
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 700,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#060a12',
    title: 'MOYA \u2014 Visor 3D',
    icon: getWindowIconPath(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false
    }
  })

  win.once('ready-to-show', () => {
    win.show()
  })

  win.once('closed', () => {
    if (mainWindow === win) mainWindow = null
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })

  win.webContents.on('will-navigate', (event, url) => {
    const currentUrl = win.webContents.getURL()
    const devUrl = process.env.ELECTRON_RENDERER_URL
    const isDevOrigin = Boolean(isDev && devUrl && url.startsWith(devUrl))
    const isFileOrigin = !isDev && url.startsWith('file://')
    if (url !== currentUrl && !isDevOrigin && !isFileOrigin) {
      event.preventDefault()
    }
  })

  if (isDev) {
    win.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') {
        win.webContents.toggleDevTools()
        event.preventDefault()
      }
    })
  }

  const rendererUrl = process.env.ELECTRON_RENDERER_URL
  if (isDev && rendererUrl) {
    void win.loadURL(rendererUrl)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()

if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  })

  app
    .whenReady()
    .then(() => {
      loadEnvironment()
      protocol.handle(MOYA_SCHEME, handleMoyaProtocol)
      configurePermissions()
      registerIpcHandlers(connectivity)
      Menu.setApplicationMenu(null)

      connectivity.onChange((state) => {
        for (const win of BrowserWindow.getAllWindows()) {
          if (!win.isDestroyed()) {
            win.webContents.send(IPC_CHANNELS.connectivityChanged, state)
          }
        }
      })
      connectivity.start()

      mainWindow = createWindow()

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
          mainWindow = createWindow()
        }
      })
    })
    .catch((error: unknown) => {
      console.error('[MOYA] Error de arranque:', error)
      app.quit()
    })

  app.on('window-all-closed', () => {
    connectivity.stop()
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', () => {
    connectivity.stop()
  })
}
