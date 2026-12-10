/**
 * 屋脊与脊兽
 * ---------------------------------------------------------------
 * 正脊 / 垂脊 / 戗脊 / 博脊 + 吻兽 / 垂兽 / 走兽 / 宝顶 / 山花。
 * 脊兽默认用简化几何占位；若 AssetRegistry 里有同名 .glb（ridge.chiwen 等），
 * 自动换成模型实例 —— 这就是"可替换接口"。
 */

import * as THREE from 'three'
import { MeshBuilder, meshOf } from '../geom/mesh'
import { hipLine, profileY, ridgeLine } from '../core/roof'
import type { BuildCtx, BuildResult } from './context'
import { countStats } from './context'

type V3 = [number, number, number]

/** 简化正吻：座 + 卷尾 */
function chiwenShape(mb: MeshBuilder, x: number, y: number, z: number, dk: number, flip: number) {
  mb.addBox([x, y + 1.2 * dk, z], [3.2 * dk, 2.4 * dk, 2.4 * dk], 0.5)
  // 卷尾（用 4 段折线管近似）
  const path: V3[] = []
  for (let i = 0; i <= 6; i++) {
    const t = i / 6
    const ang = t * Math.PI * 0.9
    path.push([
      x - flip * (1.2 * dk) * Math.sin(ang) * 1.2,
      y + 2.4 * dk + t * 4.2 * dk,
      z + (1 - Math.cos(ang)) * 1.4 * dk * flip,
    ])
  }
  mb.addTube(path, 2.2 * dk, 1.6 * dk)
  mb.addBox([x - flip * 2.2 * dk, y + 6.4 * dk, z], [1.6 * dk, 1.6 * dk, 1.6 * dk], 0.5)
}

export function buildRidges(ctx: BuildCtx): BuildResult {
  const { p, m, prof, mats, registry } = ctx
  const dk = m.dk
  const g = new THREE.Group()
  g.name = '屋脊'

  const ridgeY = profileY(prof.pts, prof.eaveHalfZ)
  const juanpeng = prof.juanpeng
  const ridgeMb = new MeshBuilder(0.8)
  const beastMb = new MeshBuilder(0.5)

  // ---------- 正脊 ----------
  const halfRidge = prof.ridgeHalf
  if (!juanpeng) {
    const rh = 5.2 * dk
    const rw = 3.0 * dk
    // 脊身：中间略高，两端起翘
    const seg = 24
    for (let i = 0; i < seg; i++) {
      const t0 = i / seg
      const t1 = (i + 1) / seg
      const x0 = -halfRidge + 2 * halfRidge * t0
      const x1 = -halfRidge + 2 * halfRidge * t1
      const lift = (t: number) => Math.pow(Math.abs(t * 2 - 1), 3) * 1.6 * dk
      const y0 = ridgeY + rh / 2 + lift(t0)
      const y1 = ridgeY + rh / 2 + lift(t1)
      ridgeMb.addQuad(
        [x0, y0 - rh / 2, rw / 2],
        [x1, y1 - rh / 2, rw / 2],
        [x1, y1 + rh / 2, rw / 2],
        [x0, y0 + rh / 2, rw / 2],
      )
      ridgeMb.addQuad(
        [x1, y1 - rh / 2, -rw / 2],
        [x0, y0 - rh / 2, -rw / 2],
        [x0, y0 + rh / 2, -rw / 2],
        [x1, y1 + rh / 2, -rw / 2],
      )
      ridgeMb.addQuad(
        [x0, y0 + rh / 2, rw / 2],
        [x1, y1 + rh / 2, rw / 2],
        [x1, y1 + rh / 2, -rw / 2],
        [x0, y0 + rh / 2, -rw / 2],
      )
    }
    // 脊下瓦条
    ridgeMb.addBox([0, ridgeY - 0.4 * dk, 0], [2 * halfRidge, 1.0 * dk, rw * 1.35], 0.8)
  } else {
    // 卷棚：罗锅脊（低矮圆脊）
    const path: V3[] = []
    for (let i = 0; i <= 30; i++) {
      const x = -halfRidge + (2 * halfRidge * i) / 30
      path.push([x, ridgeY - 0.3 * dk, 0])
    }
    ridgeMb.addTube(path, 4.2 * dk, 2.6 * dk)
  }

  // ---------- 垂脊 / 戗脊 ----------
  const hip = prof.hip
  if (hip) {
    for (const sx of [1, -1]) {
      for (const sz of [1, -1]) {
        const line = hipLine(p, m, prof, sx, sz)
        ridgeMb.addTube(line, 2.6 * dk, 2.2 * dk)
        // 走兽：沿垂脊等距布置 5 只（含仙人）
        const n = 5
        for (let i = 0; i < n; i++) {
          const t = 0.08 + (i / (n - 1)) * 0.5
          const idx = Math.min(line.length - 1, Math.round(t * (line.length - 1)))
          const q = line[idx]
          if (registry.has('ridge.paoshou')) {
            // 有模型时交给模型
            continue
          }
          beastMb.addBox([q[0], q[1] + 1.4 * dk, q[2]], [1.1 * dk, 1.6 * dk, 1.1 * dk], 0.4)
        }
        // 垂兽（脊根处大兽）
        const q0 = line[Math.round(line.length * 0.28)]
        if (!registry.has('ridge.chuishou')) {
          beastMb.addBox([q0[0], q0[1] + 2.0 * dk, q0[2]], [2.2 * dk, 2.8 * dk, 1.6 * dk], 0.4)
        }
      }
    }
  } else {
    // 硬山/悬山：沿山墙顶的边脊
    for (const sx of [1, -1]) {
      const x = sx * prof.xLimit
      const path: V3[] = []
      for (let i = 0; i <= 16; i++) {
        const z = m.eaveHalfZ - (2 * m.eaveHalfZ * i) / 16
        const d = m.eaveHalfZ - Math.abs(z)
        path.push([x, profileY(prof.pts, Math.max(0, d)) + 0.6 * dk, z])
      }
      ridgeMb.addTube(path, 2.4 * dk, 2.0 * dk)
    }
  }

  // ---------- 博脊 + 山花（歇山）----------
  if (p.roofType === 'xieshan') {
    const yBase = prof.shanhuaY
    // 山花底边落在 檐檁线上，即 z = ±总进深/2
    const zShan = m.totalZ / 2
    for (const sx of [1, -1]) {
      // 博脊（沿山花底皮）
      ridgeMb.addBox([sx * prof.shanhuaX, yBase + 0.8 * dk, 0], [2.2 * dk, 1.6 * dk, zShan * 2], 0.6)

      // 山花板：底边 yBase，上缘顺屋面剖面
      const poly: [number, number][] = [
        [-zShan, yBase],
        [zShan, yBase],
      ]
      for (let i = 0; i <= 12; i++) {
        const z = zShan - (2 * zShan * i) / 12
        poly.push([z, Math.max(yBase, profileY(prof.pts, m.eaveHalfZ - Math.abs(z)) - 0.02)])
      }
      const shanMb = new MeshBuilder(1)
      shanMb.addPanelXZ(poly, sx * prof.shanhuaX, 1.2 * dk, sx > 0 ? 1 : -1)
      g.add(meshOf(shanMb, mats.woodDark, `山花板${sx > 0 ? '右' : '左'}`))
    }
  }

  // ---------- 盝顶宝顶 ----------
  if (p.roofType === 'luding' && prof.yFlat !== undefined) {
    const r = 4.2 * dk
    const lathe: [number, number][] = [
      [0, prof.yFlat + 1.2 * dk],
      [r, prof.yFlat + 1.2 * dk],
      [r * 0.9, prof.yFlat + 3.2 * dk],
      [r * 0.5, prof.yFlat + 4.6 * dk],
      [r * 0.18, prof.yFlat + 5.6 * dk],
      [0, prof.yFlat + 6.2 * dk],
    ]
    beastMb.addLathe(lathe, 16)
    // 圈脊
    const hx = prof.ridgeHalf
    const hz = prof.eaveHalfZ * 0.28
    const ring: V3[] = [
      [-hx, prof.yFlat, -hz],
      [hx, prof.yFlat, -hz],
      [hx, prof.yFlat, hz],
      [-hx, prof.yFlat, hz],
      [-hx, prof.yFlat, -hz],
    ]
    ridgeMb.addTube(ring, 3.0 * dk, 2.0 * dk)
  }

  // ---------- 正吻 ----------
  const ends: [number, number][] = [
    [halfRidge, 1],
    [-halfRidge, -1],
  ]
  if (!juanpeng) {
    for (const [x, flip] of ends) {
      if (registry.has('ridge.chiwen')) {
        const inst = registry.cloneInstance('ridge.chiwen')
        if (inst) {
          const tpl = registry.getTemplate('ridge.chiwen')!
          inst.position.set(x, ridgeY, 0)
          inst.rotation.y = flip > 0 ? -Math.PI / 2 : Math.PI / 2
          inst.scale.setScalar(dk / tpl.standardDoukou)
          g.add(inst)
          continue
        }
      }
      chiwenShape(beastMb, x, ridgeY, 0, dk, flip)
    }
  }

  g.add(meshOf(ridgeMb, mats.ridge, '屋脊'))
  g.add(meshOf(beastMb, mats.gold, '脊兽（简化）'))

  return { group: g, stats: countStats(g) }
}
