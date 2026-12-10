/**
 * 程序化贴图（CanvasTexture）
 * ---------------------------------------------------------------
 * 一套和玺彩画占位 + 瓦垄 + 石/木/砖/灰浆。
 * 全部按"1 纹理周期 = uvWorld 米"的约定，和 MeshBuilder 的自动 UV 对齐。
 */

import * as THREE from 'three'

function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return { c, ctx: c.getContext('2d')! }
}

function finish(c: HTMLCanvasElement, repeat: [number, number] = [1, 1]) {
  const t = new THREE.CanvasTexture(c)
  t.wrapS = THREE.RepeatWrapping
  t.wrapT = THREE.RepeatWrapping
  t.repeat.set(repeat[0], repeat[1])
  t.anisotropy = 4
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function rnd(seed: number) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

/** 瓦垄条纹（筒瓦 + 板瓦），U 方向为垄距，V 方向为坡长 */
export function makeTileTexture(glaze: 'yellow' | 'green' | 'gray' = 'yellow') {
  const { c, ctx } = makeCanvas(256, 256)
  const base = glaze === 'yellow' ? '#d9a527' : glaze === 'green' ? '#2f6b3a' : '#6b6b6b'
  const dark = glaze === 'yellow' ? '#8d6412' : glaze === 'green' ? '#12331c' : '#3b3b3b'
  const light = glaze === 'yellow' ? '#f3cf6a' : glaze === 'green' ? '#63a06a' : '#9a9a9a'
  ctx.fillStyle = dark
  ctx.fillRect(0, 0, 256, 256)
  // 每 32px 一垄：板瓦底 + 筒瓦凸起
  for (let i = 0; i < 8; i++) {
    const x = i * 32
    const g = ctx.createLinearGradient(x, 0, x + 32, 0)
    g.addColorStop(0, dark)
    g.addColorStop(0.22, base)
    g.addColorStop(0.5, light)
    g.addColorStop(0.78, base)
    g.addColorStop(1, dark)
    ctx.fillStyle = g
    ctx.fillRect(x, 0, 32, 256)
  }
  // 瓦片横向接缝
  ctx.strokeStyle = 'rgba(0,0,0,0.18)'
  ctx.lineWidth = 2
  for (let y = 0; y < 256; y += 32) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(256, y)
    ctx.stroke()
  }
  // 高光条
  ctx.strokeStyle = 'rgba(255,255,255,0.20)'
  ctx.lineWidth = 3
  for (let i = 0; i < 8; i++) {
    const x = i * 32 + 16
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, 256)
    ctx.stroke()
  }
  return finish(c)
}

/** 和玺彩画：横向 箍头/找头/枋心 分段，金线分界（贴在长条额枋上） */
export function makeCaihuaTexture(scheme: 'hexicaihua' | 'xuanzi' | 'sujiang' = 'hexicaihua') {
  const W = 1024
  const H = 128
  const { c, ctx } = makeCanvas(W, H)
  const blue = scheme === 'sujiang' ? '#2b4a6f' : '#1d4e89'
  const green = scheme === 'sujiang' ? '#3d6b52' : '#1f6b45'
  const gold = '#e2c168'
  const ink = '#12233a'

  ctx.fillStyle = ink
  ctx.fillRect(0, 0, W, H)

  // 竖向分段：箍头(0-8%) 找头(8-30%) 枋心(30-70%) 找头(70-92%) 箍头(92-100%)
  const segs: [number, number, string][] = [
    [0.0, 0.09, blue],
    [0.09, 0.30, green],
    [0.30, 0.70, blue],
    [0.70, 0.91, green],
    [0.91, 1.0, blue],
  ]
  for (const [a, b, col] of segs) {
    ctx.fillStyle = col
    ctx.fillRect(a * W, 0, (b - a) * W, H)
  }

  // 金线分界 + 退晕
  ctx.strokeStyle = gold
  ctx.lineWidth = 5
  for (const x of [0.09, 0.30, 0.70, 0.91]) {
    ctx.beginPath()
    ctx.moveTo(x * W, 0)
    ctx.lineTo(x * W, H)
    ctx.stroke()
  }
  // 箍头内的金串珠
  ctx.fillStyle = gold
  for (const [a, b] of [
    [0.01, 0.08],
    [0.92, 0.99],
  ]) {
    for (let y = 10; y < H; y += 26) {
      ctx.beginPath()
      ctx.arc((a + (b - a) * 0.5) * W, y, 3.2, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // 枋心：金龙抽象纹（和玺）/ 素心
  if (scheme === 'hexicaihua') {
    ctx.strokeStyle = gold
    ctx.lineWidth = 4
    const cx = 0.5 * W
    // 简化的云龙：几道涡旋
    for (let k = 0; k < 3; k++) {
      ctx.beginPath()
      const r = 12 + k * 14
      for (let t = 0; t <= 20; t++) {
        const ang = (t / 20) * Math.PI * 2.4 + k
        const rr = r * (0.55 + 0.45 * Math.sin(t * 0.7 + k))
        const x = cx + Math.cos(ang) * rr * 2.4
        const y = H / 2 + Math.sin(ang) * rr * 0.7
        if (t === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
    // 宝珠
    ctx.fillStyle = gold
    ctx.beginPath()
    ctx.arc(cx, H * 0.5, 9, 0, Math.PI * 2)
    ctx.fill()
  }

  // 上下金边（枋子上下皮）
  ctx.fillStyle = gold
  ctx.fillRect(0, 0, W, 5)
  ctx.fillRect(0, H - 5, W, 5)
  return finish(c)
}

/** 石材 */
export function makeStoneTexture(tint = '#b9b3a4') {
  const { c, ctx } = makeCanvas(256, 256)
  ctx.fillStyle = tint
  ctx.fillRect(0, 0, 256, 256)
  const r = rnd(7)
  for (let i = 0; i < 1500; i++) {
    const x = r() * 256
    const y = r() * 256
    const s = r() * 2.4
    ctx.fillStyle = `rgba(${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},0.05)`
    ctx.fillRect(x, y, s, s)
  }
  // 石缝
  ctx.strokeStyle = 'rgba(0,0,0,0.12)'
  ctx.lineWidth = 2
  for (let y = 0; y < 256; y += 64) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(256, y)
    ctx.stroke()
  }
  return finish(c)
}

/** 木纹（柱、梁） */
export function makeWoodTexture(tint = '#8d3b2f') {
  const { c, ctx } = makeCanvas(256, 256)
  ctx.fillStyle = tint
  ctx.fillRect(0, 0, 256, 256)
  const r = rnd(19)
  for (let i = 0; i < 60; i++) {
    ctx.strokeStyle = `rgba(0,0,0,${0.03 + r() * 0.06})`
    ctx.lineWidth = 0.6 + r() * 1.6
    ctx.beginPath()
    const x = r() * 256
    ctx.moveTo(x, 0)
    for (let y = 0; y < 256; y += 16) ctx.lineTo(x + Math.sin(y * 0.05 + i) * 3, y)
    ctx.stroke()
  }
  return finish(c)
}

/** 城砖 / 山墙 */
export function makeBrickTexture(tint = '#8a8377') {
  const { c, ctx } = makeCanvas(256, 256)
  ctx.fillStyle = '#6f685d'
  ctx.fillRect(0, 0, 256, 256)
  const bw = 64
  const bh = 24
  const r = rnd(31)
  for (let row = 0; row < 256 / bh; row++) {
    const off = row % 2 ? bw / 2 : 0
    for (let col = -1; col < 256 / bw + 1; col++) {
      const x = col * bw + off
      const y = row * bh
      const g = 0.85 + r() * 0.25
      ctx.fillStyle = `rgb(${138 * g | 0},${131 * g | 0},${119 * g | 0})`
      ctx.fillRect(x + 1.5, y + 1.5, bw - 3, bh - 3)
    }
  }
  return finish(c)
}

/** 灰浆墙面 */
export function makePlasterTexture() {
  const { c, ctx } = makeCanvas(128, 128)
  ctx.fillStyle = '#d9d2c4'
  ctx.fillRect(0, 0, 128, 128)
  const r = rnd(53)
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(0,0,0,${r() * 0.05})`
    ctx.fillRect(r() * 128, r() * 128, 2, 2)
  }
  return finish(c)
}

/** 隔扇棂条（步步锦 + 裙板），一张贴图对应一扇门 */
export function makeLatticeTexture() {
  const W = 256
  const H = 512
  const { c, ctx } = makeCanvas(W, H)
  ctx.fillStyle = '#7d2b22'
  ctx.fillRect(0, 0, W, H)
  // 抹头分界：上/中/下
  const bands = [
    0,
    H * 0.34,
    H * 0.42,
    H * 0.62,
    H * 0.94,
    H,
  ]
  ctx.strokeStyle = '#5a1d16'
  ctx.lineWidth = 10
  for (const y of bands) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(W, y)
    ctx.stroke()
  }
  // 上部格心：灯笼锦
  ctx.strokeStyle = '#c9a24a'
  ctx.lineWidth = 4
  const cx0 = 8
  const cx1 = W - 8
  const cy0 = bands[1]
  const cy1 = bands[2]
  for (let i = 0; i <= 4; i++) {
    const x = cx0 + ((cx1 - cx0) * i) / 4
    ctx.beginPath()
    ctx.moveTo(x, cy0)
    ctx.lineTo(x, cy1)
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.moveTo(cx0, (cy0 + cy1) / 2)
  ctx.lineTo(cx1, (cy0 + cy1) / 2)
  ctx.stroke()
  // 中部格心（大格）
  for (let i = 0; i <= 5; i++) {
    const x = cx0 + ((cx1 - cx0) * i) / 5
    ctx.beginPath()
    ctx.moveTo(x, bands[3])
    ctx.lineTo(x, bands[4])
    ctx.stroke()
  }
  for (let i = 0; i <= 6; i++) {
    const y = bands[3] + ((bands[4] - bands[3]) * i) / 6
    ctx.beginPath()
    ctx.moveTo(cx0, y)
    ctx.lineTo(cx1, y)
    ctx.stroke()
  }
  // 裙板
  ctx.fillStyle = '#8e3327'
  ctx.fillRect(10, bands[4] + 6, W - 20, H - bands[4] - 12)
  return finish(c)
}

/** 地面/散水 */
export function makeGroundTexture() {
  const { c, ctx } = makeCanvas(256, 256)
  ctx.fillStyle = '#8f8878'
  ctx.fillRect(0, 0, 256, 256)
  ctx.strokeStyle = 'rgba(0,0,0,0.14)'
  ctx.lineWidth = 2
  for (let i = 0; i < 4; i++) {
    ctx.strokeRect(i * 64 + 1, i * 64 + 1, 62, 62)
  }
  return finish(c)
}
