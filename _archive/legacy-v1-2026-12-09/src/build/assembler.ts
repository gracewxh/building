/**
 * BuildingAssembler —— 组装层
 * ---------------------------------------------------------------
 *  - 读取 LayoutEngine 的 Placement，从 AssetRegistry 克隆实例，设置 position/rotation/scale；
 *  - 程序化构件与 .glb 实例在同一场景图合并（每层一个 Group，命名与 ACA 集合一致）；
 *  - 参数变化时按"层签名"增量重建：只重建签名变化的层，.glb 模板永不重载。
 */

import * as THREE from 'three'
import type { BuildingParams, LayerName, Modulus } from '../types'
import type { RoofProfile } from '../core/roof'
import { compileRoof } from '../core/roof'
import { computeModulus } from '../core/modulus'
import type { AssetRegistry } from '../assets/AssetRegistry'
import type { MaterialLib } from '../scene/materials'
import type { BuildCtx, BuildResult } from './context'
import { countStats } from './context'
import { buildPlatform } from './platform'
import { buildColumns } from './columns'
import { buildWalls } from './walls'
import { buildDougong } from './dougong'
import { buildBeams } from './beams'
import { buildRafters } from './rafters'
import { buildTiles } from './tiles'
import { buildRidges } from './ridges'

export const LAYER_ORDER: LayerName[] = [
  'platform',
  'columns',
  'walls',
  'dougong',
  'beams',
  'rafters',
  'tiles',
  'ridges',
]

export const LAYER_LABEL: Record<LayerName, string> = {
  platform: '1 台基层',
  columns: '2 柱网层',
  walls: '3 装修层',
  dougong: '4 斗栱层',
  beams: '5 梁架层',
  rafters: '6 椽架层',
  tiles: '8 瓦作层',
  ridges: '屋脊脊兽',
}

const BUILDERS: Record<LayerName, (ctx: BuildCtx) => BuildResult> = {
  platform: buildPlatform,
  columns: buildColumns,
  walls: buildWalls,
  dougong: buildDougong,
  beams: buildBeams,
  rafters: buildRafters,
  tiles: buildTiles,
  ridges: buildRidges,
}

/** 每层的重建签名：只有影响该层的参数才进签名 */
const SIGS: Record<LayerName, (p: BuildingParams) => string> = {
  platform: (p) => [p.doukou, p.bayCount, p.depthSteps, p.stepDk, p.platformHeight, p.steps].join('|'),
  columns: (p) => [p.doukou, p.bayCount, p.depthSteps, p.stepDk, p.roofType, p.platformHeight].join('|'),
  walls: (p) =>
    [p.doukou, p.bayCount, p.depthSteps, p.stepDk, p.wallType, p.roofType, p.platformHeight, p.retract].join('|'),
  dougong: (p) =>
    [p.doukou, p.bayCount, p.depthSteps, p.stepDk, p.roofType, p.dougong, p.useDougong].join('|'),
  beams: (p) =>
    [p.doukou, p.bayCount, p.depthSteps, p.stepDk, p.roofType, p.ridgeForm, p.liftRatios.join(','), p.platformHeight, p.dougong].join('|'),
  rafters: (p) =>
    [p.doukou, p.bayCount, p.depthSteps, p.stepDk, p.roofType, p.ridgeForm, p.liftRatios.join(','), p.lift, p.flare, p.retract, p.push].join('|'),
  tiles: (p) =>
    [p.doukou, p.bayCount, p.depthSteps, p.stepDk, p.roofType, p.ridgeForm, p.liftRatios.join(','), p.lift, p.flare, p.retract, p.push, p.tileInstances].join('|'),
  ridges: (p) =>
    [p.doukou, p.bayCount, p.depthSteps, p.stepDk, p.roofType, p.ridgeForm, p.liftRatios.join(','), p.retract, p.push].join('|'),
}

export interface LayerInfo {
  name: LayerName
  label: string
  stats: { meshes: number; triangles: number; instances: number }
  rebuilt: boolean
}

export interface AssemblyInfo {
  layers: LayerInfo[]
  modulus: Modulus
  roof: RoofProfile
  triangles: number
  rebuildMs: number
  dougong: { glb: number; proc: number }
}

export class BuildingAssembler {
  readonly root = new THREE.Group()
  private layers = new Map<LayerName, { group: THREE.Group; sig: string; stats: LayerInfo['stats'] }>()
  private lastInfo: AssemblyInfo | null = null

  constructor(private registry: AssetRegistry, private mats: MaterialLib) {
    this.root.name = 'ACA筑韵古建'
  }

  /** 材质库换肤（改彩画配色）后强制全量重建 */
  setMaterials(mats: MaterialLib) {
    this.mats = mats
    this.layers.clear()
    this.root.clear()
  }

  update(p: BuildingParams): AssemblyInfo {
    const t0 = performance.now()
    const m = computeModulus(p)
    const prof = compileRoof(p, m)
    const ctx: BuildCtx = { p, m, prof, mats: this.mats, registry: this.registry }
    const layers: LayerInfo[] = []
    let total = 0

    for (const name of LAYER_ORDER) {
      const sig = SIGS[name](p)
      const prev = this.layers.get(name)
      let rebuilt = false
      if (!prev || prev.sig !== sig) {
        if (prev) {
          this.root.remove(prev.group)
          disposeGroup(prev.group)
        }
        const { group, stats } = BUILDERS[name](ctx)
        group.userData.layer = name
        const visible = prev ? prev.group.visible : true
        group.visible = visible
        this.root.add(group)
        this.layers.set(name, { group, sig, stats })
        rebuilt = true
        total += stats.triangles
      } else {
        total += prev.stats.triangles
      }
      const cur = this.layers.get(name)!
      layers.push({ name, label: LAYER_LABEL[name], stats: cur.stats, rebuilt })
    }

    const dgGroup = this.layers.get('dougong')?.group
    const info: AssemblyInfo = {
      layers,
      modulus: m,
      roof: prof,
      triangles: total,
      rebuildMs: performance.now() - t0,
      dougong: {
        glb: (dgGroup?.userData.glbCount as number) ?? 0,
        proc: (dgGroup?.userData.procCount as number) ?? 0,
      },
    }
    this.lastInfo = info
    return info
  }

  get info() {
    return this.lastInfo
  }

  setLayerVisible(name: LayerName, visible: boolean) {
    const l = this.layers.get(name)
    if (l) l.group.visible = visible
  }

  dispose() {
    for (const l of this.layers.values()) {
      this.root.remove(l.group)
      disposeGroup(l.group)
    }
    this.layers.clear()
  }
}

/** 释放一层的几何（材质是共享库，不在这里 dispose） */
function disposeGroup(g: THREE.Object3D) {
  g.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (mesh.isMesh && mesh.geometry && !mesh.userData.shared) mesh.geometry.dispose()
  })
  g.clear()
}

export { countStats }
