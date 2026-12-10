/**
 * 4-斗栱层
 * ---------------------------------------------------------------
 * 布局完全由 LayoutEngine（纯 TS）给出，这一层只负责：
 *   1) 有匹配的 .glb 模板 → cloneInstance + setPosition/Rotation/Scale；
 *   2) 没有（形制不符或文件缺失）→ 按斗科尺寸表程序化兜底，保证高度与出跳一致；
 *   3) 补上栱垫板、正心枋、挑檐枋这些"连通件"。
 *
 * 关键：绝不在循环里调用 loader.load()，每攒只是 clone（共享 geometry）。
 */

import * as THREE from 'three'
import { MeshBuilder, meshOf } from '../geom/mesh'
import { DOUGONG_TABLE, K } from '../config/consts'
import { ASSET_MANIFEST } from '../config/assets'
import { layoutDougong } from '../core/layout'
import type { DougongType } from '../types'
import type { BuildCtx, BuildResult } from './context'
import { countStats } from './context'

/** 程序化单攒斗科（形制与高度按尺寸表；面阔方向 = x，出跳 = +z） */
export function proceduralDougong(type: DougongType, dk: number, mat: THREE.Material): THREE.Group {
  const spec = DOUGONG_TABLE[type]
  const g = new THREE.Group()
  const mb = new MeshBuilder(0.5)

  const dues = 2 * dk // 坐斗高
  const cap = 1.4 * dk // 上层栱升
  const layers = Math.max(1, spec.qiao + spec.ang)
  const layerH = Math.max(1.2 * dk, (spec.heightDk * dk - dues - cap) / layers)

  // 坐斗（大斗）：长 3 斗口、进深 2.4、高 2
  mb.addBox([0, dues / 2, 0], [3 * dk, dues, 2.4 * dk], 0.3)
  // 坐斗斗欹（下收）
  mb.addBox([0, dues * 0.12, 0], [2.4 * dk, dues * 0.24, 1.9 * dk], 0.3)

  let y = dues
  for (let i = 0; i < layers; i++) {
    const isAng = i >= spec.qiao // 先翘后昂
    const zOut = (i + 1) * 3 * dk
    if (isAng) {
      // 昂：沿出跳方向的斜杆（用旋转长方体近似，体现"下昂嘴"）
      const sub = new MeshBuilder(0.5)
      sub.addBox([0, 0, 0], [1 * dk, layerH * 0.9, 7 * dk], 0.5)
      const mtx = new THREE.Matrix4().makeRotationX(-0.22)
      mtx.setPosition(0, y + layerH / 2, zOut - 1.4 * dk)
      mb.append(sub, mtx)
      // 昂嘴
      mb.addBox([0, y + layerH * 0.45, zOut + 2.2 * dk], [1.2 * dk, layerH * 0.5, 1.6 * dk], 0.4)
    } else {
      // 翘：水平出跳
      mb.addBox([0, y + layerH / 2, zOut / 2], [1 * dk, layerH * 0.8, zOut + 1.2 * dk], 0.4)
      // 翘头（三才升）
      mb.addBox([0, y + layerH * 0.9, zOut], [1.6 * dk, layerH * 0.5, 1.3 * dk], 0.4)
    }
    // 正心栱（每层一道横栱 + 升）
    mb.addBox([0, y + layerH / 2, 0], [6 * dk, layerH * 0.75, 1 * dk], 0.4)
    for (const sx of [-2.4, 0, 2.4]) {
      mb.addBox([sx * dk, y + layerH * 0.78, 0], [1.6 * dk, layerH * 0.45, 1.3 * dk], 0.3)
    }
    y += layerH
  }

  // 上层：正心枋 + 栱升
  mb.addBox([0, y + cap / 2, 0], [1 * dk, cap, 1 * dk], 0.4)
  mb.addBox([0, y + cap * 0.4, 0], [6 * dk, cap * 0.55, 1 * dk], 0.4)

  g.add(meshOf(mb, mat, `斗栱-${spec.name}`))
  return g
}

export function buildDougong(ctx: BuildCtx): BuildResult {
  const { p, m, mats, registry } = ctx
  const g = new THREE.Group()
  g.name = '4-斗栱层'

  if (!p.useDougong) return { group: g, stats: countStats(g) }

  const fillSpec = ASSET_MANIFEST['dougong.fillgap']
  const templateDoukou = fillSpec?.standardDoukou ?? 0.08
  const { placements } = layoutDougong(p, m, templateDoukou)
  const scale = p.doukou / templateDoukou

  // 模板形制是否匹配（补间/转角都是"一斗三升"，其余形制走程序化）
  const fillTpl = registry.getTemplate('dougong.fillgap')
  const cornerTpl = registry.getTemplate('dougong.corner')
  const useGlbFill = registry.has('dougong.fillgap') && fillSpec?.dougongType === p.dougong
  const useGlbCorner = registry.has('dougong.corner') && (ASSET_MANIFEST['dougong.corner']?.dougongType === p.dougong)

  if (!useGlbFill) {
    console.warn(
      `[斗栱层] 当前形制「${DOUGONG_TABLE[p.dougong].name}」没有对应的 .glb 模板` +
        `（现有模板为「${fillTpl?.fallback ? '缺失' : '一斗三升'}」），已改用尺寸表程序化生成。` +
        `把「${DOUGONG_TABLE[p.dougong].assetPrefix}.平身科 / .柱头科 / .角科」导出到 public/models 并登记到 config/assets.ts 即可切回 GLB。`,
    )
  }

  const procCache = new Map<string, THREE.Group>()
  const getProc = (kind: string) => {
    if (!procCache.has(kind)) procCache.set(kind, proceduralDougong(p.dougong, m.dk, mats.dougong))
    return procCache.get(kind)!
  }

  let glbCount = 0
  let procCount = 0
  for (const pl of placements) {
    const isCorner = pl.meta.kind === 'corner'
    const useGlb = isCorner ? useGlbCorner : useGlbFill
    if (useGlb) {
      const inst = registry.cloneInstance(pl.templateKey)
      if (inst) {
        inst.position.set(pl.position[0], pl.position[1], pl.position[2])
        inst.rotation.y = pl.rotationY
        inst.scale.setScalar(scale)
        inst.name = `斗栱-${pl.meta.kind}`
        g.add(inst)
        glbCount++
        continue
      }
    }
    // 程序化兜底：几何已在本地斗口下建好，直接放到位（几何被多个实例共享）
    const inst = getProc(pl.meta.kind).clone(true)
    inst.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (mesh.isMesh) mesh.userData.shared = true
    })
    inst.position.set(pl.position[0], pl.position[1], pl.position[2])
    inst.rotation.y = pl.rotationY
    inst.scale.setScalar(1)
    inst.name = `斗栱-${pl.meta.kind}（程序化）`
    g.add(inst)
    procCount++
  }

  // ---------- 连通件：栱垫板 / 正心枋 / 挑檐枋 ----------
  const connMb = new MeshBuilder(1)
  const boardMb = new MeshBuilder(1)
  const zs = [m.totalZ / 2, -m.totalZ / 2]
  const dgTop = m.dgTopY
  const hip = p.roofType === 'wudian' || p.roofType === 'xieshan' || p.roofType === 'luding'

  const addConn = (len: number, cx: number, cz: number, rotY: number) => {
    const subC = new MeshBuilder(1)
    const subB = new MeshBuilder(1)
    // 栱垫板：斗栱之间的薄板（自平板枋顶到正心桁下）
    subB.addBox([0, (m.pillarTopY + m.pingbanfangH + dgTop) / 2, 0], [len, dgTop - m.pillarTopY - m.pingbanfangH, 1 * m.dk], 0.8)
    // 正心枋：压在斗栱正心上
    subC.addBox([0, dgTop - 0.7 * m.dk, 0], [len, 1.4 * m.dk, 1.2 * m.dk], 0.6)
    // 挑檐枋：出跳端（挑檐桁下）
    subC.addBox([0, dgTop - 1.0 * m.dk, m.dgOut + 1.2 * m.dk], [len, 1.4 * m.dk, 1.2 * m.dk], 0.6)
    const mat = new THREE.Matrix4().makeRotationY(rotY)
    mat.setPosition(cx, 0, cz)
    connMb.append(subC, mat)
    boardMb.append(subB, mat)
  }

  for (let i = 0; i < m.pillarXs.length - 1; i++) {
    const x0 = m.pillarXs[i]
    const x1 = m.pillarXs[i + 1]
    for (const z of zs) addConn(x1 - x0, (x0 + x1) / 2, z, 0)
  }
  if (hip) {
    for (const x of [m.totalX / 2, -m.totalX / 2]) addConn(m.totalZ, x, 0, Math.PI / 2)
  }
  g.add(meshOf(boardMb, mats.woodDark, '栱垫板'))
  g.add(meshOf(connMb, mats.wood, '正心枋与挑檐枋'))

  g.userData.glbCount = glbCount
  g.userData.procCount = procCount
  g.userData.placements = placements.length
  return { group: g, stats: countStats(g) }
}
