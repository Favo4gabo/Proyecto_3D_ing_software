---
name: moya-3d-cutting
description: Corte libre Nivel 2A de MOYA con doble plano GPU, mitades A/B, despiece radial y transformaciones por pieza. Usar al tocar clipMath, DualClipManager, LayerManager, ExplodeManager, transformMath, SceneController o los paneles Pieza/Corte.
---

# MOYA — Corte 3D, despiece y transformaciones

## Cuándo usar esta skill

Cambios en `src/renderer/src/engine/{clipMath,DualClipManager,LayerManager,ExplodeManager,transformMath,SceneController}.ts`,
en `TransformPanel.tsx`/`ClipPanel.tsx`, en el contrato `ClipState`/`PartMeta`,
o al planificar el Nivel 2B.

## Modelo normalizado

- `LayerManager.build(parsedGroup, info)`:
  1. Calcula la caja raw del grupo cargado; error si está vacía o es inválida.
  2. Centra el grupo en el origen (`position -= rawCenter`) y aplica escala
     uniforme `TARGET_MODEL_SIZE / maxDim` (`TARGET_MODEL_SIZE = 3.2`) dentro de
     `fitGroupA`. El modelo queda centrado en el origen con tamaño máximo 3.2.
  3. Crea `modelRoot` (`MOYA_ModelRoot`) con `MOYA_HalfA` y `MOYA_HalfB`.
  4. Por cada `Mesh` con geometría no vacía asigna un `moyaPartId` UUID en
     `userData`, clona sus materiales para A (y marca `moyaBaseSide`,
     `moyaBaseTransparent`, `moyaBaseDepthWrite`), guarda un `PartRecord`.
  5. Clona la jerarquía A con `SkeletonUtils.clone` (comparte geometrías y
     texturas) y clona de nuevo los materiales para B; asigna `moyaHalf = 'B'`.
  6. `halfRootB.visible = false`; A visible. Devuelve `{meta, root}` con bounds y
     `PartMeta[]` (id, nombre, visible, opacidad, color, triángulos, transform).
- Todo el estado de piezas se aplica en espejo a `meshA` y `meshB`
  (`LayerManager.setPartVisible/Opacity/Color/applyRotationScale`).
- `disposeHierarchy` usa Sets para no liberar dos veces geometrías/texturas
  compartidas entre A y B.

## Corte libre Nivel 2A (`DualClipManager` + `clipMath`)

- Estado (`ClipState`): `enabled`, `normal` (unitaria en espacio local del
  modelo), `offset` ∈ [-2.5, 2.5] a lo largo de la normal, `gap` ∈ [0, 1.5],
  `showHalfA`, `showHalfB`, `mode: '2A'`. `useMoyaStore.setClip` y
  `DualClipManager.sanitize/sync` normalizan y limitan.
- Al activar:
  - `clip.sync` fija visibilidad de mitades:
    `setHalfVisibility(!enabled || showHalfA, enabled && showHalfB)` (respeta
    `userVisible` de cada pieza) y `setHalfOffsets(normal, enabled ? gap/2 : 0)`.
  - `applyMaterialClipping(true)`: `materialsA` reciben `[planeA]`,
    `materialsB` reciben `[planeB]`; `side = THREE.DoubleSide` para ver el
    interior del corte; `clipIntersection = false`; `needsUpdate = true`.
  - Al desactivar se restaura `clippingPlanes = null`, `side = moyaBaseSide`,
    offsets a 0 y B oculta.
- **Matemática de planos** (`computeCutPlanes`):
  - Plano local: normal `n`, punto `n * offset`.
  - `localPlane.applyMatrix4(matrixWorld)` (requisito de arquitectura) da el
    plano de referencia en mundo (`refWorld`).
  - `planeA`: plano de referencia desplazado `shiftA = (M(n*(offset+gap/2)) − M(n*offset))·N_mundo`.
  - `planeB`: mismo cálculo con `offset−gap/2` y normal negada (conserva el
    semiespacio negativo). `Plane.translate` recibe `N_mundo * shift`.
  - En `update()` se copian `planeA`/`planeB` sobre los mismos objetos
    referenciados por los materiales; se llama cada frame desde
    `SceneController.tick` si el corte está activo, así el corte sigue a la
    cámara/gizmo/despiece sin reconstruir geometría (0 ms, válido en mallas
    imperfectas).
- Mitades y mundo: las raíces `MOYA_HalfA/B` se desplazan `±normal*(gap/2)` en
  espacio local del `modelRoot`; `fitGroupA/B` contienen la escala uniforme. El
  plano de recorte en mundo se calcula con `matrixWorld` del `modelRoot`; como
  las mitades están desplazadas, cada una se corta exactamente en su plano
  local. Los offsets de plano (`offset`) son locales al modelo normalizado.
- **Nivel 2B (NO implementado):** CSG real (sustracción/intersección/unión) en
  Web Worker; el contrato `CsgWorkerRequest` está reservado en `shared/types.ts`.
  Si se implementa, debe ser un modo nuevo que conserve 2A como fallback.

## Despiece y transformaciones por pieza

- `ExplodeManager.rebuild()` (tras construir el modelo): para cada pieza,
  dirección radial desde el centro de la caja del modelo hacia la posición
  mundial de la malla; si es cero usa +Y; normaliza y multiplica por
  `EXPLODE_BASE_DISTANCE = 1.35` (unidades de mundo con factor 1); convierte el
  delta a espacio local del padre con `worldDeltaToLocal`. `factor` ∈ [0, 2].
- `applyRotationScale` fija rotación/escala locales en A y B.
- `commitManualPosition(id, position, factor)` fija la posición **actual**
  exactamente a `position` y recalcula la base:
  `base = position − explodeOffsetLocal * factor`, con `basePositionB = basePositionA`.
  Así el despiece sigue siendo relativo a la posición manual.
- `applyExplodeFactor(f)` escribe `mesh.position = base + offset * f` en A y B.
- `SceneController.handleGizmoObjectChange` lee la transform local de la malla
  visible (A o B), llama a `explode.applyUserTransform` y sincroniza el store
  (throttle ~80 ms y flush al soltar). `syncParts` compara el store con
  `meshA`; si difieren aplica `applyUserTransform`.
- **Importante:** al cambiar `explodeFactor`, `SceneController` llama a
  `syncSceneTransformsToStore()` para que las posiciones X/Y/Z del store (y del
  panel Pieza) reflejen la posición actual desplazada. Los campos numéricos
  editan la posición actual; al cambiarlos se recalcula la base.
- Arrastre gestual (`dragPartBy`): proyecta el delta normalizado de pantalla a
  mundo (derecha/arriba de la cámara, ganancia 0.55); si `gestureAxis` es
  `x|y|z` restringe el movimiento a ese eje global (mínimo 0.04 de proyección);
  convierte a local del padre y aplica `applyLocalDelta`; sincroniza el store
  con throttle ~90 ms.

## Invariantes y pruebas

- No compartas materiales entre A y B; no modifiques `materialsA` sin su espejo
  en B (salvo planos de corte distintos).
- No cambies `side` sin guardar/restaurar el valor base (`userData.moyaBaseSide`).
- Mantén los límites: offset ±2.5, gap 0..1.5, factor 0..2, normal unitaria con
  fallback `[1,0,0]`.
- Pruebas relevantes: `tests/geometryAndMath.test.ts`,
  `tests/layerAndClip.test.ts`, `tests/store.test.ts`. Ejecuta `npm test` y
  `npm run typecheck` tras cualquier cambio.
- Smoke test manual: abrir un modelo multi-pieza, activar Corte, mover
  normal/offset/gap, ocultar Mitad A/B, cambiar a Pieza, seleccionar una pieza,
  mover con gizmo y con inputs, ajustar despiece y comprobar que los campos
  X/Y/Z acompañan.
