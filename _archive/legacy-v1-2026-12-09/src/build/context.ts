/**
 * 构件生成器公共上下文
 * 所有 builder 都只依赖 ctx（参数 + 模数 + 屋面剖面 + 材质 + 资源库）
 */

import type { BuildingParams, Modulus } from '../types'
import type { RoofProfile } from '../core/roof'
import type { MaterialLib } from '../scene/materials'
import type { AssetRegistry } from '../assets/AssetRegistry'

export interface BuildCtx {
  p: BuildingParams
  m: Modulus
  prof: RoofProfile
  mats: MaterialLib
  registry: AssetRegistry
}

export interface BuildResult {
  group: import('three').Group
  stats: { meshes: number; triangles: number; instances: number }
}

export function emptyStats() {
  return { meshes: 0, triangles: 0, instances: 0 }
}

/** 统计一个 Group 的网格/三角形数 */
export function countStats(group: import('three').Group) {
  const s = { meshes: 0, triangles: 0, instances: 0 }
  group.traverse((o) => {
    const mesh = o as import('three').Mesh
    if (!(mesh as unknown as { isMesh?: boolean }).isMesh) return
    s.meshes++
    const idx = mesh.geometry?.getIndex()
    const tri = idx ? idx.count / 3 : (mesh.geometry?.getAttribute('position')?.count ?? 0) / 3
    const count = (mesh as unknown as { isInstancedMesh?: boolean }).isInstancedMesh
      ? (mesh as unknown as { count: number }).count
      : 1
    if (count > 1) s.instances += count
    s.triangles += tri * count
  })
  s.triangles = Math.round(s.triangles)
  return s
}
