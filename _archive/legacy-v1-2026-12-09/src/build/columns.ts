/**
 * 2-柱网层：檐柱、大额枋、由额垫板、小额枋、平板枋、雀替、霸王拳
 * 额枋贴图按"一开间一张和玺彩画"写 UV（u 沿开间 0..1，v 沿枋高 0..1）
 */

import * as THREE from 'three'
import { MeshBuilder, meshOf } from '../geom/mesh'
import { K, PLATFORM } from '../config/consts'
import type { BuildCtx, BuildResult } from './context'
import { countStats } from './context'

type V3 = [number, number, number]

/** 四侧面贴彩画的盒子（u 沿长度 0..1，v 沿高 0..1） */
function caihuaBox(mb: MeshBuilder, center: V3, size: V3) {
  const [cx, cy, cz] = center
  const hx = size[0] / 2
  const hy = size[1] / 2
  const hz = size[2] / 2
  const x0 = cx - hx, x1 = cx + hx
  const y0 = cy - hy, y1 = cy + hy
  const z0 = cz - hz, z1 = cz + hz
  mb.addQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [
    [0, 0], [1, 0], [1, 1], [0, 1],
  ])
  mb.addQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [
    [0, 0], [1, 0], [1, 1], [0, 1],
  ])
  mb.addQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [
    [0, 0], [0.12, 0], [0.12, 1], [0, 1],
  ])
  mb.addQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [
    [0, 0], [0.12, 0], [0.12, 1], [0, 1],
  ])
  mb.addQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0])
  mb.addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1])
}

export function buildColumns(ctx: BuildCtx): BuildResult {
  const { p, m, mats } = ctx
  const dk = m.dk
  const pd = m.pd
  const g = new THREE.Group()
  g.name = '2-柱网层'

  const baseY = m.platformH + PLATFORM.PILLARBASE_HEIGHT * 0.6
  const topY = m.pillarTopY
  const r = m.pillarD / 2
  const zs = [m.totalZ / 2, -m.totalZ / 2]
  const hip = p.roofType === 'wudian' || p.roofType === 'xieshan' || p.roofType === 'luding'

  // ---------- 檐柱 ----------
  const colMb = new MeshBuilder(0.6)
  for (const x of m.pillarXs) {
    for (const z of zs) {
      const r1 = r * 0.97 // 收分 3%
      colMb.addLathe(
        [
          [r, baseY],
          [r, baseY + (topY - baseY) * 0.35],
          [r1, topY - dk * 0.4],
          [r1 * 0.9, topY],
        ],
        18,
        x,
        z,
      )
    }
  }
  g.add(meshOf(colMb, mats.paintRed, '檐柱'))

  // ---------- 额枋族 ----------
  const efH = K.EFANG_LARGE_H * dk
  const efY = K.EFANG_LARGE_Y * dk
  const sfH = K.EFANG_SMALL_H * dk
  const sfY = K.EFANG_SMALL_Y * dk
  const boardH = K.BOARD_YOUE_H * dk
  const boardY = K.BOARD_YOUE_Y * dk

  const caiMb = new MeshBuilder(1)
  const boardMb = new MeshBuilder(1)
  const detailMb = new MeshBuilder(1)

  /**
   * 一段额枋族（局部长度沿 x，中心在原点），再旋转平移到目标位置
   */
  const addFang = (len: number, cx: number, cz: number, rotY: number) => {
    const subCai = new MeshBuilder(1)
    const subBoard = new MeshBuilder(1)
    const subDetail = new MeshBuilder(1)

    caihuaBox(subCai, [0, topY - efH / 2, 0], [len, efH, efY])
    subBoard.addBox([0, topY - efH - boardH / 2, 0], [len, boardH, boardY], 0.8)
    caihuaBox(subCai, [0, topY - efH - boardH - sfH / 2, 0], [len, sfH, sfY])
    // 雀替（两端，简化三角块用长方体代）
    for (const sx of [-len / 2 + len * 0.1, len / 2 - len * 0.1]) {
      subDetail.addBox([sx, topY - efH - boardH - sfH - 2.4 * dk, 0], [len * 0.16, 4.8 * dk, sfY * 1.05], 0.8)
    }
    // 霸王拳（枋头外挑）
    for (const sx of [-len / 2 - 0.5 * dk, len / 2 + 0.5 * dk]) {
      subDetail.addBox([sx, topY - efH / 2, 0], [1 * dk, efH * 0.85, efY * 0.9], 0.5)
    }

    const mat = new THREE.Matrix4().makeRotationY(rotY)
    mat.setPosition(cx, 0, cz)
    caiMb.append(subCai, mat)
    boardMb.append(subBoard, mat)
    detailMb.append(subDetail, mat)
  }

  // 前后檐：逐开间
  for (let i = 0; i < m.pillarXs.length - 1; i++) {
    const x0 = m.pillarXs[i]
    const x1 = m.pillarXs[i + 1]
    for (const z of zs) addFang(x1 - x0, (x0 + x1) / 2, z, 0)
  }
  // 山面：只有转角柱，整进深一段
  if (hip) {
    for (const x of [m.totalX / 2, -m.totalX / 2]) {
      addFang(m.totalZ, x, 0, Math.PI / 2)
    }
  }

  g.add(meshOf(caiMb, mats.caihua, '额枋'))
  g.add(meshOf(boardMb, mats.wood, '由额垫板'))
  g.add(meshOf(detailMb, mats.woodDark, '雀替与霸王拳'))

  // ---------- 平板枋 ----------
  const pbH = m.pingbanfangH
  const pbY = K.PINGBANFANG_Y * dk
  const pbMb = new MeshBuilder(1)
  const yMid = (m.pillarTopY + m.pillarTopY + pbH) / 2
  for (const z of zs) {
    caihuaBox(pbMb, [0, yMid, z], [m.totalX + pbY * 0.5, pbH, pbY])
  }
  if (hip) {
    for (const x of [m.totalX / 2, -m.totalX / 2]) {
      const sub = new MeshBuilder(1)
      caihuaBox(sub, [0, yMid, 0], [m.totalZ + pbY * 0.5, pbH, pbY])
      const mat = new THREE.Matrix4().makeRotationY(Math.PI / 2)
      mat.setPosition(x, 0, 0)
      pbMb.append(sub, mat)
    }
  }
  g.add(meshOf(pbMb, mats.caihua, '平板枋'))

  return { group: g, stats: countStats(g) }
}
