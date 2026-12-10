/**
 * 1-台基层：台明 + 阶条石 + 散水 + 踏跺
 * 台明高 = 2 柱径（清式大式），下檐出 = 2.4 柱径
 */

import * as THREE from 'three'
import { MeshBuilder, meshOf, rectPlan } from '../geom/mesh'
import { K, PLATFORM } from '../config/consts'
import type { BuildCtx, BuildResult } from './context'
import { countStats } from './context'

export function buildPlatform(ctx: BuildCtx): BuildResult {
  const { p, m, mats } = ctx
  const dk = m.dk
  const pd = m.pd
  const group = new THREE.Group()
  group.name = '1-台基层'

  const extX = K.PLATFORM_EXTEND_PD * pd
  const hx = m.totalX / 2 + extX
  const hz = m.totalZ / 2 + extX
  const H = m.platformH

  const mb = new MeshBuilder(1.2)
  // 台明主体
  mb.addPrism(rectPlan(-hx, -hz, hx, hz), 0, H * 0.86, false)

  // 阶条石：顶部一圈（4 条石板）
  const bandW = 0.35
  const topY0 = H * 0.86
  const topY1 = H
  const bands: [number, number, number, number][] = [
    [-hx, hz - bandW, hx, hz],
    [-hx, -hz, hx, -hz + bandW],
    [-hx, -hz, -hx + bandW, hz],
    [hx - bandW, -hz, hx, hz],
  ]
  for (const [x0, z0, x1, z1] of bands) {
    mb.addBox([(x0 + x1) / 2, (topY0 + topY1) / 2, (z0 + z1) / 2], [x1 - x0, topY1 - topY0, z1 - z0], 0.9)
  }
  // 台面（阶条石围出的内部平台）
  mb.addBox([0, topY1 - 0.02, 0], [(hx - bandW) * 2, 0.04, (hz - bandW) * 2], 0.9)

  group.add(meshOf(mb, mats.stone, '台明'))

  // 柱顶石（每根柱一块）
  const baseMb = new MeshBuilder(0.5)
  const slots = ctx.m
  const colXs = slots.pillarXs
  const baseH = PLATFORM.PILLARBASE_HEIGHT
  const baseW = PLATFORM.PILLARBASE_WIDTH * pd
  for (const x of colXs) {
    for (const z of [m.totalZ / 2, -m.totalZ / 2]) {
      // 鼓镜式柱顶石：方座 + 圆鼓
      baseMb.addBox([x, H + baseH * 0.35, z], [baseW, baseH * 0.7, baseW], 0.6)
      const prof: [number, number][] = [
        [baseW * 0.42, H + baseH * 0.5],
        [baseW * 0.5, H + baseH * 0.72],
        [baseW * 0.46, H + baseH],
        [baseW * 0.38, H + baseH * 1.05],
      ]
      baseMb.addLathe(prof, 16, x, z)
    }
  }
  group.add(meshOf(baseMb, mats.stoneDark, '柱顶石'))

  // 散水
  const sanMb = new MeshBuilder(1)
  const sw = K.SANSHUI_WIDTH * dk * 0.5
  const plan4 = rectPlan(-hx - sw, -hz - sw, hx + sw, hz + sw)
  const inner = rectPlan(-hx, -hz, hx, hz)
  for (let i = 0; i < 4; i++) {
    const a = inner[i]
    const b = inner[(i + 1) % 4]
    const c = plan4[(i + 1) % 4]
    const d = plan4[i]
    sanMb.addQuad([a[0], 0.02, a[1]], [b[0], 0.02, b[1]], [c[0], 0.06, c[1]], [d[0], 0.06, d[1]])
  }
  group.add(meshOf(sanMb, mats.ground, '散水'))

  // 踏跺
  if (p.steps) {
    group.add(buildSteps(ctx, hz, H))
  }

  return { group, stats: countStats(group) }
}

/** 踏跺：阶梯 + 垂带 */
function buildSteps(ctx: BuildCtx, frontZ: number, platformH: number): THREE.Group {
  const { m, mats } = ctx
  const g = new THREE.Group()
  g.name = '踏跺'
  const stepH = PLATFORM.STEP_HEIGHT
  const n = Math.max(2, Math.round(platformH / stepH))
  const realH = platformH / n
  const stepD = realH * K.STEP_RATIO
  // 踏跺宽取明间宽度的 0.62
  const widest = Math.max(...m.bays.map((b) => b.width))
  const w = widest * 0.62

  const mb = new MeshBuilder(0.8)
  for (let i = 0; i < n; i++) {
    // 每一级台阶只占一级踏面深，所以最靠台基的一级最高、最外一级最矮
    const y1 = platformH - i * realH
    const z0 = frontZ + i * stepD
    const z1 = frontZ + (i + 1) * stepD
    mb.addBox([0, y1 / 2, (z0 + z1) / 2], [w, y1, z1 - z0], 0.7)
  }
  // 垂带：两侧斜石板
  const sideW = PLATFORM.STEP_SIDE_WIDTH * w * 0.5
  for (const sx of [-1, 1]) {
    const sub = new MeshBuilder(1)
    // 斜板局部坐标：沿 +z 下坡，y 由高到低
    const len = Math.hypot(n * stepD, platformH)
    sub.addBox([0, 0, 0], [0.18, len, 0.22], 0.6)
    const mat4 = new THREE.Matrix4()
    const ang = Math.atan2(platformH, n * stepD)
    mat4.makeRotationX(-ang)
    const cy = platformH / 2
    const cz = frontZ + (n * stepD) / 2
    mat4.setPosition(sx * (w / 2 + sideW * 0.5), cy, cz)
    mb.append(sub, mat4)
  }
  g.add(meshOf(mb, mats.stoneDark, '踏跺'))
  return g
}
