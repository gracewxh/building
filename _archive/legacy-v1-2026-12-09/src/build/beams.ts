/**
 * 5-梁架层：檩（桁）、大梁/三架梁、金瓜柱/脊瓜柱
 * 檩位直接取模数层的举架结果 —— 举架是"一串檩条高度"，梁架跟着檩走。
 */

import * as THREE from 'three'
import { MeshBuilder, meshOf } from '../geom/mesh'
import { K } from '../config/consts'
import type { BuildCtx, BuildResult } from './context'
import { countStats } from './context'

export function buildBeams(ctx: BuildCtx): BuildResult {
  const { p, m, mats } = ctx
  const dk = m.dk
  const pd = m.pd
  const g = new THREE.Group()
  g.name = '5-梁架层'

  const zOut = K.HENG_EXTEND * dk * 0.5 // 檩出梢（硬山不出梢）
  const outExtend =
    p.roofType === 'yingshan' ? 0 : p.roofType === 'xuanshan' ? zOut : m.dgOut * 0.4 + zOut * 0.6

  // ---------- 檩（沿 x 的通长圆木）----------
  const purlinMb = new MeshBuilder(0.8)
  const len = m.totalX + outExtend * 2
  const hengR = (K.HENG_COMMON_D * dk) / 2

  const addPurlinX = (z: number, yTop: number, r: number) => {
    const sub = new MeshBuilder(0.8)
    // 沿 Y 造圆柱，再转 90° 躺平
    sub.addLathe(
      [
        [0, -len / 2],
        [r, -len / 2],
        [r, len / 2],
        [0, len / 2],
      ],
      14,
    )
    const mat = new THREE.Matrix4().makeRotationZ(Math.PI / 2)
    mat.setPosition(0, yTop - r, z)
    purlinMb.append(sub, mat)
  }

  const juanpeng = p.ridgeForm === 'juanpeng'
  for (const pl of m.purlins) {
    if (pl.isRidge && juanpeng) {
      // 卷棚：脊改为两根等高的檩
      const half = (K.JUANPENG_SPAN * dk) / 2
      addPurlinX(half, pl.y, hengR)
      addPurlinX(-half, pl.y, hengR)
    } else if (pl.step === 0) {
      addPurlinX(pl.z, pl.y, hengR)
      addPurlinX(-pl.z, pl.y, hengR)
      // 挑檐桁
      const ty = m.dgTopY + hengR * 2 - 0.6 * dk
      addPurlinX(pl.z + m.dgOut + 1.2 * dk, ty, (K.HENG_TIAOYAN_D * dk) / 2)
      addPurlinX(-pl.z - m.dgOut - 1.2 * dk, ty, (K.HENG_TIAOYAN_D * dk) / 2)
    } else if (!pl.isRidge) {
      addPurlinX(pl.z, pl.y, hengR)
      addPurlinX(-pl.z, pl.y, hengR)
    } else {
      addPurlinX(0, pl.y, hengR)
    }
  }
  g.add(meshOf(purlinMb, mats.woodDark, '檩桁'))

  // ---------- 梁架 ----------
  const beamH = 1.4 * pd
  const beamW = 1.1 * pd
  const beamMb = new MeshBuilder(1)
  const postMb = new MeshBuilder(1)
  const postW = 5.2 * dk

  const eaveY = m.purlins[0].y - hengR // 檐檁下皮
  const stepPurlins = m.purlins.filter((q) => !q.isRidge)

  for (const x of m.pillarXs) {
    // 大梁（五架梁）：通进深
    beamMb.addBox([x, eaveY - beamH / 2, 0], [beamW, beamH, m.totalZ + m.pillarD * 0.4], 0.9)
    // 金瓜柱（顶到金檁下皮）
    if (stepPurlins.length > 1) {
      const jin = stepPurlins[1]
      for (const sz of [-1, 1]) {
        postMb.addBox([x, (eaveY - beamH + jin.y - hengR) / 2, sz * jin.z], [postW, jin.y - hengR - (eaveY - beamH), postW], 0.6)
      }
      // 三架梁
      const topBeamY = jin.y - hengR
      beamMb.addBox([x, topBeamY - beamH * 0.55, 0], [beamW * 0.85, beamH * 0.75, jin.z * 2 + postW], 0.9)
      // 脊瓜柱
      const ridge = m.purlins[m.purlins.length - 1]
      const postH = ridge.y - hengR - (topBeamY - beamH * 0.55)
      if (postH > 0.1) {
        const zTop = juanpeng ? (K.JUANPENG_SPAN * dk) / 2 : 0
        postMb.addBox([x, topBeamY - beamH * 0.55 + postH / 2, zTop], [postW * 0.9, postH, postW * 0.9], 0.6)
        if (juanpeng) postMb.addBox([x, topBeamY - beamH * 0.55 + postH / 2, -zTop], [postW * 0.9, postH, postW * 0.9], 0.6)
      }
    }
  }
  g.add(meshOf(beamMb, mats.wood, '梁架'))
  g.add(meshOf(postMb, mats.woodDark, '瓜柱'))

  // ---------- 垫板（檩下通长薄板）----------
  const boardMb = new MeshBuilder(0.8)
  for (const pl of m.purlins) {
    for (const z of [pl.z, -pl.z]) {
      if (pl.step === 0) continue
      boardMb.addBox([0, pl.y - hengR * 1.6, z], [m.totalX, 4 * dk, 1.5 * dk], 0.9)
    }
  }
  g.add(meshOf(boardMb, mats.woodDark, '垫板'))

  return { group: g, stats: countStats(g) }
}
