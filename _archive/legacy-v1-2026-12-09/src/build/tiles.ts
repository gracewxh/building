/**
 * 8-瓦作层：屋面（BufferGeometry + CanvasTexture 瓦垄占位）+ 筒瓦实例
 * ---------------------------------------------------------------
 * 两层结构：
 *   ① 连续坡面：拓扑稳定，UV 的 U 沿面阔、V 沿坡长，由举架控制点折出；
 *   ② 筒瓦实例：InstancedMesh 按垄距排布半圆柱，视觉上把"折面"变成"瓦垄"。
 * 贴图与实例的参数都随斗口缩放，改斗口不会散架。
 */

import * as THREE from 'three'
import { MeshBuilder, meshOf } from '../geom/mesh'
import { roofSurface } from '../core/roof'
import type { BuildCtx, BuildResult } from './context'
import { countStats } from './context'

export function buildTiles(ctx: BuildCtx): BuildResult {
  const { p, m, prof, mats } = ctx
  const dk = m.dk
  const g = new THREE.Group()
  g.name = '8-瓦作层'

  const xLim = prof.xLimit
  const zLim = m.eaveHalfZ

  // 斗口相关的瓦件尺度（五样瓦：筒瓦宽 16cm ≈ 2 斗口）
  const pitch = 4 * dk // 一垄（底瓦+盖瓦）
  const tileLen = 4.5 * dk
  const tileR = 1.0 * dk

  const texPeriodU = pitch * 8 // 一张贴图 8 垄
  const texPeriodV = tileLen * 8

  // ---------- ① 屋面 ----------
  const mb = new MeshBuilder(1)
  const nu = 64
  const nv = 72
  mb.addGrid(nu, nv, (u, v) => {
    const x = -xLim + 2 * xLim * u
    const z = -zLim + 2 * zLim * v
    const sp = roofSurface(p, m, prof, x, z)
    return {
      p: [sp.x, sp.y, sp.z] as [number, number, number],
      uv: [x / texPeriodU, sp.d / texPeriodV] as [number, number],
      valid: sp.inside,
    }
  })
  const roofMesh = meshOf(mb, mats.tile, '瓦面')
  g.add(roofMesh)

  // ---------- 望板（瓦面下一层，遮住椽空）----------
  const wb = new MeshBuilder(1)
  wb.addGrid(nu, nv, (u, v) => {
    const x = -xLim + 2 * xLim * u
    const z = -zLim + 2 * zLim * v
    const sp = roofSurface(p, m, prof, x, z)
    return {
      p: [sp.x, sp.y - 0.06, sp.z] as [number, number, number],
      uv: [x / 1.2, sp.d / 1.2] as [number, number],
      valid: sp.inside,
    }
  })
  g.add(meshOf(wb, mats.sheathing, '望板'))

  // ---------- ② 筒瓦实例 ----------
  if (p.tileInstances) {
    const list: { pos: THREE.Vector3; quat: THREE.Quaternion; len: number }[] = []
    const cols = Math.max(4, Math.floor((2 * xLim) / pitch))
    const realPitch = (2 * xLim) / cols
    const v0 = new THREE.Vector3()
    const v1 = new THREE.Vector3()

    for (let i = 0; i <= cols; i++) {
      const x = -xLim + i * realPitch
      // 前坡（z>0 到脊）与后坡镜像
      for (const sz of [1, -1]) {
        let zPrev: number | null = null
        let prevPt: [number, number, number] | null = null
        const rows = Math.max(3, Math.floor((zLim * 1.0) / tileLen))
        for (let r = 0; r <= rows; r++) {
          const z = sz * (zLim - (zLim / rows) * r)
          const sp = roofSurface(p, m, prof, x, z)
          if (!sp.inside) {
            zPrev = null
            prevPt = null
            continue
          }
          const cur: [number, number, number] = [sp.x, sp.y + tileR * 0.15, sp.z]
          if (prevPt) {
            v0.set(prevPt[0], prevPt[1], prevPt[2])
            v1.set(cur[0], cur[1], cur[2])
            const len = v0.distanceTo(v1)
            if (len > 1e-3) {
              const dir = v1.clone().sub(v0).normalize()
              // 坡面法线 ≈ dir × xAxis
              const side = new THREE.Vector3(1, 0, 0)
              const up = new THREE.Vector3().crossVectors(side, dir).normalize()
              const quat = new THREE.Quaternion().setFromRotationMatrix(
                new THREE.Matrix4().makeBasis(side, dir, up),
              )
              list.push({
                pos: v0.clone().add(v1).multiplyScalar(0.5),
                quat,
                len: len * 1.04,
              })
            }
          }
          prevPt = cur
          zPrev = z
        }
      }
    }

    if (list.length) {
      const geo = new THREE.CylinderGeometry(tileR, tileR, 1, 8, 1, true, 0, Math.PI)
      // 半圆筒：让凸面朝上（局部 +X 为凸面方向）
      geo.rotateZ(Math.PI / 2)
      const inst = new THREE.InstancedMesh(geo, mats.ridge, list.length)
      inst.name = '筒瓦'
      const mtx = new THREE.Matrix4()
      const sc = new THREE.Vector3()
      for (let i = 0; i < list.length; i++) {
        const it = list[i]
        sc.set(tileR, it.len, tileR)
        mtx.compose(it.pos, it.quat, sc)
        inst.setMatrixAt(i, mtx)
      }
      inst.instanceMatrix.needsUpdate = true
      inst.castShadow = true
      inst.receiveShadow = true
      g.add(inst)
    }
  }

  return { group: g, stats: countStats(g) }
}
