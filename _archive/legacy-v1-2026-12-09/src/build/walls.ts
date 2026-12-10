/**
 * 3-装修层：山墙 / 槛墙 / 隔扇 / 槛窗 / 后檐墙
 * 硬山、悬山做山墙；庑殿、歇山山面敞开（由梁架与山花处理）
 */

import * as THREE from 'three'
import { MeshBuilder, meshOf, addUvBox } from '../geom/mesh'
import { K } from '../config/consts'
import { profileY } from '../core/roof'
import type { BuildCtx, BuildResult } from './context'
import { countStats } from './context'

export function buildWalls(ctx: BuildCtx): BuildResult {
  const { p, m, prof, mats } = ctx
  const dk = m.dk
  const pd = m.pd
  const g = new THREE.Group()
  g.name = '3-装修层'

  const H = m.platformH
  const topY = m.pillarTopY
  const wallThick = K.WALL_DEPTH_PD * pd // 槛墙厚 1.5 柱径
  const brickThick = K.SHANQIANG_WIDTH * dk // 山墙 1.5 柱径
  const zs = [m.totalZ / 2, -m.totalZ / 2]

  // ---------- 山墙（硬山 / 悬山）----------
  const gable = p.roofType === 'yingshan' || p.roofType === 'xuanshan' || p.roofType === 'xieshan'
  if (gable) {
    const wallMb = new MeshBuilder(0.8)
    const zh = m.totalZ / 2
    // 山墙轮廓：下缘平台，上缘顺屋面剖面
    const poly: [number, number][] = [
      [-zh, H],
      [zh, H],
    ]
    const steps = 24
    for (let i = 0; i <= steps; i++) {
      const z = zh - (2 * zh * i) / steps
      const d = m.eaveHalfZ - Math.abs(z)
      let yTop = profileY(prof.pts, Math.max(0, d)) - 0.10
      if (p.roofType === 'xieshan' && prof.shanhuaY && yTop > prof.shanhuaY - 0.05) {
        // 歇山：山墙只到山花底
        yTop = Math.min(yTop, prof.shanhuaY - 0.05)
      }
      poly.push([z, Math.max(H + 0.1, yTop)])
    }
    for (const sx of [-1, 1]) {
      // 歇山山墙退到山花平面内
      const x = sx * (p.roofType === 'xieshan' ? prof.shanhuaX : m.totalX / 2)
      wallMb.addPanelXZ(poly, x, brickThick, sx > 0 ? 1 : -1)
    }
    g.add(meshOf(wallMb, mats.brick, '山墙'))
  }

  // ---------- 后檐墙 ----------
  const backMb = new MeshBuilder(0.8)
  {
    const z = -m.totalZ / 2
    const y0 = H
    const y1 = topY - (K.EFANG_LARGE_H + K.BOARD_YOUE_H + K.EFANG_SMALL_H) * dk
    backMb.addBox([0, (y0 + y1) / 2, z], [m.totalX - m.pillarD * 0.6, y1 - y0, wallThick], 0.8)
  }
  g.add(meshOf(backMb, mats.brick, '后檐墙'))

  // ---------- 前檐装修 ----------
  const frontZ = m.totalZ / 2
  const sillH = H + (topY - H) * 0.33 // 槛墙高 ≈ 柱高 1/3
  const frameTop = topY - (K.EFANG_LARGE_H + K.BOARD_YOUE_H + K.EFANG_SMALL_H) * dk

  const sillMb = new MeshBuilder(0.8)
  const frameMb = new MeshBuilder(1)
  const leafMb = new MeshBuilder(1)

  for (const bay of m.bays) {
    const bw = bay.width - m.pillarD
    const x0 = bay.center - bw / 2
    // 下槛 / 榻板
    sillMb.addBox([bay.center, (H + sillH) / 2, frontZ], [bw, sillH - H, wallThick], 0.8)
    sillMb.addBox([bay.center, sillH + 0.03, frontZ], [bw + 0.1, 0.06, wallThick * 1.15], 0.6)

    if (p.wallType === 'wall') {
      const wb = new MeshBuilder(0.8)
      wb.addBox([bay.center, (sillH + frameTop) / 2, frontZ], [bw, frameTop - sillH, wallThick], 0.8)
      frameMb.append(wb)
      continue
    }

    // 槛框：上槛（横）+ 抱框（竖）
    const kanH = 0.4 * pd
    frameMb.addBox([bay.center, frameTop - kanH / 2, frontZ], [bw, kanH, wallThick * 0.9], 0.8)
    for (const sx of [-1, 1]) {
      frameMb.addBox([bay.center + sx * bw / 2, (sillH + frameTop) / 2, frontZ], [0.5 * pd, frameTop - sillH, wallThick * 0.9], 0.8)
    }

    // 门/窗扇
    const nPanel = Math.max(2, Math.round(bw / (p.wallType === 'kanchuang' ? 0.8 : 0.75)))
    const pw = bw / nPanel
    const leafTop = p.wallType === 'kanchuang' ? frameTop - kanH : frameTop - kanH
    const leafBottom = p.wallType === 'kanchuang' ? sillH : sillH
    for (let i = 0; i < nPanel; i++) {
      const cx = bay.center - bw / 2 + pw * (i + 0.5)
      addUvBox(leafMb, [cx, (leafBottom + leafTop) / 2, frontZ], [pw * 0.96, leafTop - leafBottom, 0.22 * pd])
    }
    // 横披窗（门上的亮子）
    if (p.wallType === 'geshan') {
      const hpTop = frameTop - kanH
      const hpBottom = hpTop - 1.2
      if (hpBottom > sillH + 1.5) {
        addUvBox(leafMb, [bay.center, (hpBottom + hpTop) / 2, frontZ], [bw * 0.94, hpTop - hpBottom, 0.18 * pd])
      }
    }
  }

  g.add(meshOf(sillMb, mats.brick, '槛墙与榻板'))
  g.add(meshOf(frameMb, mats.wood, '槛框'))
  g.add(meshOf(leafMb, mats.lattice, '隔扇/槛窗'))

  return { group: g, stats: countStats(g) }
}
