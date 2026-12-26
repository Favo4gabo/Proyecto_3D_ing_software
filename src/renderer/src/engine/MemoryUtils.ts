import * as THREE from 'three'

export interface DisposeReport {
  geometries: number
  materials: number
  textures: number
}

function isTexture(value: unknown): value is THREE.Texture {
  return Boolean(value && typeof value === 'object' && (value as THREE.Texture).isTexture === true)
}

function collectMaterialTextures(material: THREE.Material, textures: Set<THREE.Texture>): void {
  for (const value of Object.values(material)) {
    if (isTexture(value)) {
      textures.add(value)
    } else if (value && typeof value === 'object') {
      // ShaderMaterial: las texturas viven dentro de `uniforms`.
      const uniforms = (value as { uniforms?: Record<string, { value?: unknown }> }).uniforms
      if (uniforms) {
        for (const uniform of Object.values(uniforms)) {
          if (isTexture(uniform?.value)) textures.add(uniform.value)
        }
      }
    }
  }
}

/**
 * Libera explícitamente geometrías, materiales y texturas de una jerarquía Three.js.
 * Usa Sets para no llamar a dispose() dos veces sobre recursos compartidos
 * (Mitad A y Mitad B comparten geometrías y texturas).
 */
export function disposeHierarchy(root: THREE.Object3D): DisposeReport {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  const textures = new Set<THREE.Texture>()

  root.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (mesh.geometry) geometries.add(mesh.geometry)

    const material = mesh.material
    if (Array.isArray(material)) {
      for (const item of material) {
        if (item) materials.add(item)
      }
    } else if (material) {
      materials.add(material)
    }
  })

  for (const material of materials) {
    collectMaterialTextures(material, textures)
  }

  // Primero texturas, luego materiales y finalmente geometrías.
  for (const texture of textures) texture.dispose()
  for (const material of materials) material.dispose()
  for (const geometry of geometries) geometry.dispose()

  root.removeFromParent()
  root.clear()

  return { geometries: geometries.size, materials: materials.size, textures: textures.size }
}

/** Libera listas internas de render del WebGLRenderer tras descargar un modelo. */
export function disposeRendererCaches(renderer: THREE.WebGLRenderer): void {
  renderer.renderLists.dispose()
}
