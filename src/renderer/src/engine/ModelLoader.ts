import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import {
  PRIMARY_MODEL_EXTENSIONS,
  type PrimaryModelFormat,
  type SelectedModelFile
} from '../shared/types'

const DRACO_DECODER_PATH = 'moya://draco/'

export interface ParsedModel {
  group: THREE.Group
  format: PrimaryModelFormat
  name: string
  /** Blob URLs de recursos auxiliares; se revocan al descargar el modelo. */
  objectUrls: string[]
}

export function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  if (view.byteOffset === 0 && view.byteLength === view.buffer.byteLength && view.buffer instanceof ArrayBuffer) {
    return view.buffer
  }
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer
}

function mimeForExt(ext: string): string {
  switch (ext) {
    case 'png':
      return 'image/png'
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'webp':
      return 'image/webp'
    case 'bmp':
      return 'image/bmp'
    case 'gif':
      return 'image/gif'
    case 'gltf':
      return 'model/gltf+json'
    case 'glb':
      return 'model/gltf-binary'
    case 'bin':
      return 'application/octet-stream'
    default:
      return 'text/plain'
  }
}

function isPrimaryFormat(ext: string): ext is PrimaryModelFormat {
  return (PRIMARY_MODEL_EXTENSIONS as readonly string[]).includes(ext)
}

function ensureMaterialArray(material: THREE.Material | THREE.Material[]): THREE.Material[] {
  return Array.isArray(material) ? material : [material]
}

/**
 * Carga modelos 3D locales con Three.js.
 * Los archivos llegan como bytes desde el Main Process (sin file:// ni red).
 * Soporta GLB/GLTF (con Draco), DAE, OBJ (+MTL) y STL.
 */
export class ModelLoader {
  private readonly dracoLoader: DRACOLoader

  constructor() {
    this.dracoLoader = new DRACOLoader()
    this.dracoLoader.setDecoderPath(DRACO_DECODER_PATH)
  }

  dispose(): void {
    this.dracoLoader.dispose()
  }

  async parseFiles(files: SelectedModelFile[]): Promise<ParsedModel> {
    const primary = files.find((file) => isPrimaryFormat(file.ext))
    if (!primary || !isPrimaryFormat(primary.ext)) {
      const received = files.map((file) => `.${file.ext}`).join(', ') || 'ninguno'
      throw new Error(
        `Formato no soportado (${received}). Abre un archivo .glb, .gltf, .dae, .obj o .stl; puedes seleccionar también sus texturas, .bin o .mtl.`
      )
    }

    const objectUrls: string[] = []
    const blobUrlsByName = new Map<string, string>()

    try {
      // Recursos auxiliares (texturas, .bin, .mtl) disponibles como blob URLs locales.
      for (const file of files) {
        if (file === primary) {
          continue
        }
        const url = URL.createObjectURL(new Blob([toArrayBuffer(file.data)], { type: mimeForExt(file.ext) }))
        objectUrls.push(url)
        blobUrlsByName.set(file.name.toLowerCase(), url)
      }

      const manager = new THREE.LoadingManager()
      manager.setURLModifier((url) => {
        if (!url) return url
        const cleaned = decodeURIComponent(url.split(/[?#]/)[0] ?? url)
        const baseName = cleaned.split(/[\\/]/).pop()?.toLowerCase() ?? ''
        return blobUrlsByName.get(baseName) ?? url
      })

      let loaded: THREE.Object3D

      switch (primary.ext) {
        case 'glb':
        case 'gltf': {
          const loader = new GLTFLoader(manager)
          loader.setDRACOLoader(this.dracoLoader)
          const payload =
            primary.ext === 'glb' ? toArrayBuffer(primary.data) : new TextDecoder('utf-8').decode(primary.data)
          const gltf = await loader.parseAsync(payload, '')
          loaded = gltf.scene
          break
        }

        case 'dae': {
          const loader = new ColladaLoader(manager)
          const collada = loader.parse(new TextDecoder('utf-8').decode(primary.data), '')
          if (!collada?.scene) throw new Error('El archivo Collada no contiene una escena válida.')
          loaded = collada.scene
          break
        }

        case 'obj': {
          const objText = new TextDecoder('utf-8').decode(primary.data)
          const loader = new OBJLoader(manager)

          const mtlFile = this.findCompanionMtl(objText, files)
          if (mtlFile) {
            const mtlText = new TextDecoder('utf-8').decode(mtlFile.data)
            const mtlLoader = new MTLLoader(manager)
            const materials = mtlLoader.parse(mtlText, '')
            materials.preload()
            loader.setMaterials(materials)
          }

          loaded = loader.parse(objText)
          break
        }

        case 'stl': {
          const geometry = new STLLoader().parse(toArrayBuffer(primary.data))
          const material = new THREE.MeshStandardMaterial({
            color: 0x93c5fd,
            roughness: 0.55,
            metalness: 0.15
          })
          const mesh = new THREE.Mesh(geometry, material)
          mesh.name = primary.name.replace(/\.[^.]+$/, '')
          loaded = mesh
          break
        }
      }

      this.prepareGeometry(loaded)

      const group = new THREE.Group()
      group.name = 'moya-loaded-root'
      group.add(loaded)

      return {
        group,
        format: primary.ext,
        name: primary.name.replace(/\.[^.]+$/, '') || 'Modelo sin nombre',
        objectUrls
      }
    } catch (error) {
      for (const url of objectUrls) URL.revokeObjectURL(url)
      throw error
    }
  }

  private findCompanionMtl(objText: string, files: SelectedModelFile[]): SelectedModelFile | undefined {
    const mtlFiles = files.filter((file) => file.ext === 'mtl')
    if (mtlFiles.length === 0) return undefined

    const match = /^mtllib\s+(.+)$/m.exec(objText)
    const referenced = match?.[1]?.trim().split(/\s+/).pop()?.toLowerCase()
    if (referenced) {
      const exact = mtlFiles.find((file) => file.name.toLowerCase() === referenced)
      if (exact) return exact
    }
    return mtlFiles[0]
  }

  private prepareGeometry(root: THREE.Object3D): void {
    root.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh) return
      const geometry = mesh.geometry as THREE.BufferGeometry | undefined
      if (!geometry) return

      const position = geometry.getAttribute('position')
      if (!position || position.count === 0) {
        // Malla vacía: se conserva invisible para no romper la jerarquía.
        mesh.visible = false
        return
      }

      if (!geometry.getAttribute('normal')) {
        geometry.computeVertexNormals()
      }

      if (!mesh.material) {
        mesh.material = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.6, metalness: 0.1 })
        return
      }

      const materials = ensureMaterialArray(mesh.material)
      for (const material of materials) {
        const map = (material as THREE.MeshStandardMaterial | undefined)?.map
        if (map && map.isTexture) {
          // Los loaders no-GLTF no siempre marcan el color space de texturas base.
          map.colorSpace = THREE.SRGBColorSpace
        }
      }
    })
  }
}
