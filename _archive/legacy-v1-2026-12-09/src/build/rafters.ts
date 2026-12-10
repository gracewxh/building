/**
 * 6-椽架层：檐椽 / 飞椽 / 翼角椽 / 角梁 / 大连檐
 * ---------------------------------------------------------------
 * 翼角椽不是单独建模的构件：它沿 roofPoint() 给出的角梁曲线辐射生成，
 * 出冲（平面外推）与起翘（竖向抬升）直接继承屋面函数，保证与瓦面严丝合缝。
 */

import * as THREE from 'three'
import { MeshBuilder, meshOf } from '../geom/mesh'
import { K } from '../config/consts'
import { eaveOutline, roofPoint, roofSurface, wingOptions } from '../core/roof'
import type { BuildCtx, BuildResult } from './context'
import { countStats } from './context'

type V3 = [number, number, number]

export function buildRafters(ctx: BuildCtx): BuildResult {
  const { p, m, prof, mats } = ctx
  const dk = m.dk
  const g = new THREE.Group()
  g.name = '6-椽架层'

  const rD = K.YUANCHUAN_D * dk // 椽径
  const space = rD * 2.1 // 椽当
  const xLim = prof.xLimit
  const zEave = m.eaveHalfZ
  const hip = prof.hip
  const o = wingOptions(p, m)

  // ---------- 檐椽 + 飞椽 ----------
  const mb = new MeshBuilder(1)
  const stepLen = m.stepLen
  const yanChuEnd = m.totalZ / 2 + K.YANCHUAN_EX * dk

  const cols = Math.max(6, Math.floor((2 * xLim) / space))
  const realSpace = (2 * xLim) / cols

  const sampleDown = (x: number, z: number): V3 => {
    const sp = roofSurface(p, m, prof, x, z)
    return [sp.x, sp.y - 0.06 - rD * 0.75, sp.z]
  }

  for (let i = 0; i <= cols; i++) {
    const x = -xLim + i * realSpace
    for (const sz of [1, -1]) {
      // 檐椽：檐檁 → 檐椽端
      const path: V3[] = []
      const zStart = sz * (m.totalZ / 2)
      const zStop = sz * yanChuEnd
      for (let k = 0; k <= 5; k++) {
        const z = zStart + ((zStop - zStart) * k) / 5
        path.push(sampleDown(x, z))
      }
      mb.addTube(path, rD, rD)
      // 飞椽：檐椽端 → 瓦口（方椽，头高尾低）
      const fPath: V3[] = []
      const zF0 = zStop
      const zF1 = sz * (zEave + 0.02)
      for (let k = 0; k <= 3; k++) {
        const z = zF0 + ((zF1 - zF0) * k) / 3
        const sp = roofSurface(p, m, prof, x, z)
        fPath.push([sp.x, sp.y - 0.05 - K.FLYRAFTER_H * dk * 0.9, sp.z])
      }
      mb.addTube(fPath, K.FLYRAFTER_Y * dk, K.FLYRAFTER_H * dk)
    }
  }
  g.add(meshOf(mb, mats.rafter, '檐椽与飞椽'))

  // ---------- 大连檐（沿檐口一圈）----------
  const outline = eaveOutline(p, m, 20)
  const dm = new MeshBuilder(1)
  dm.addTube(outline, K.DALIANYAN_Y * dk * 1.2, K.DALIANYAN_H * dk, [0, 1, 0])
  g.add(meshOf(dm, mats.flyRafter, '大连檐'))

  // ---------- 翼角（角梁 + 翼角椽辐射）----------
  if (hip) {
    const cornerMb = new MeshBuilder(1)
    const corners: [number, number][] = [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ]
    const nWing = 9
    for (const [sx, sz] of corners) {
      // 角梁：自角柱上方沿对角线到檐角（继承 roofPoint 的出冲起翘）
      const inner: V3 = [sx * (m.totalX / 2), m.eavePurlinY + 2.5 * dk, sz * (m.totalZ / 2)]
      const outerPlan: [number, number] = [sx * m.eaveHalfX, sz * m.eaveHalfZ]
      const op = roofPoint(o, [sx * (m.totalX / 2), sz * (m.totalZ / 2)], outerPlan, 1, 1)
      const angPath: V3[] = []
      for (let k = 0; k <= 8; k++) {
        const t = k / 8
        const pt = roofPoint(
          o,
          [sx * (m.totalX / 2), sz * (m.totalZ / 2)],
          outerPlan,
          1,
          t,
        )
        angPath.push([pt[0], pt[1] - K.JIAOLIANG_H * dk * 0.5, pt[2]])
      }
      cornerMb.addTube(angPath, K.JIAOLIANG_Y * dk, K.JIAOLIANG_H * dk)
      // 翼角椽：椽尾聚在角梁上，椽头沿檐口铺开（真正的辐射状）
      const wingRun = 4.2 * rD * 3 // 翼角段沿檐口的长度
      for (let i = 1; i <= nWing; i++) {
        const k = i / nWing // 0 = 紧贴角梁，1 = 接到正身椽
        const po: [number, number] = [sx * m.eaveHalfX, sz * (m.eaveHalfZ - k * wingRun)]
        const pi: [number, number] = [sx * (m.totalX / 2), sz * (m.totalZ / 2 - k * 0.35 * wingRun)]
        const u = 1 - k
        const pOut = roofPoint(o, pi, po, u, 1)
        const pIn = roofPoint(o, pi, po, u, 0.15)
        const path: V3[] = []
        for (let s = 0; s <= 4; s++) {
          const tt = s / 4
          path.push([
            pIn[0] + (pOut[0] - pIn[0]) * tt,
            pIn[1] + (pOut[1] - pIn[1]) * tt - rD * 0.8,
            pIn[2] + (pOut[2] - pIn[2]) * tt,
          ])
        }
        cornerMb.addTube(path, rD * 0.9, rD * 0.9)
      }
      // 套兽/仔角梁端头
      cornerMb.addBox([op[0], op[1] - K.JIAOLIANG_H * dk * 0.3, op[2]], [K.JIAOLIANG_Y * dk * 1.4, K.JIAOLIANG_H * dk, K.JIAOLIANG_Y * dk * 1.4], 0.4)
      void inner
    }
    g.add(meshOf(cornerMb, mats.flyRafter, '翼角与角梁'))
  }

  // ---------- 里口木（檐椽间的小挡板）----------
  const liMb = new MeshBuilder(1)
  for (const sz of [1, -1]) {
    const y = m.eavePurlinY - 0.05 - rD
    liMb.addBox([0, y, sz * (m.totalZ / 2 + K.YANCHUAN_EX * dk * 0.45)], [2 * xLim, 1.8 * dk, 1.5 * dk], 0.8)
  }
  g.add(meshOf(liMb, mats.woodDark, '里口木'))

  return { group: g, stats: countStats(g) }
}
