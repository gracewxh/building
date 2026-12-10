/**
 * 底层几何词汇
 * ---------------------------------------------------------------
 * box / prismN / sweepPlan / lathe / tube / quad / fan —— 全部往同一组
 * position / normal / uv / index 数组追加，最后一次 build 成 BufferGeometry。
 *
 * 绕序约定：从外部看逆时针（CCW）。addQuad(a,b,c,d) 的法线 = (b-a)×(c-a)，
 * 只要按"外表面逆时针"传入即得朝外法线；addBox 已按此写好，可作模板复制。
 *
 * 贴图密度：默认 1 纹理单位 = 1 m，按面法线主轴做平面投影 UV。
 */

import * as THREE from 'three'

export type V3 = [number, number, number]

const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _c = new THREE.Vector3()
const _n = new THREE.Vector3()

export class MeshBuilder {
  pos: number[] = []
  nor: number[] = []
  uv: number[] = []
  idx: number[] = []
  /** 1 个贴图周期对应的世界尺寸（m） */
  uvWorld = 1

  constructor(uvWorld = 1) {
    this.uvWorld = uvWorld
  }

  private pushVertex(p: V3, u: number, v: number) {
    this.pos.push(p[0], p[1], p[2])
    this.uv.push(u, v)
    this.nor.push(0, 1, 0) // 占位，最后统一重算
    return this.pos.length / 3 - 1
  }

  /** 自动 UV：把面投影到法线主轴所在平面 */
  private autoUV(a: V3, b: V3, c: V3): [number, number][] {
    _a.set(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    _b.set(c[0] - a[0], c[1] - a[1], c[2] - a[2])
    _n.copy(_a).cross(_b).normalize()
    const ax = Math.abs(_n.x)
    const ay = Math.abs(_n.y)
    const az = Math.abs(_n.z)
    const s = 1 / this.uvWorld
    if (ay >= ax && ay >= az) return [
      [a[0] * s, a[2] * s],
      [b[0] * s, b[2] * s],
      [c[0] * s, c[2] * s],
      [a[0] * s, a[2] * s],
    ]
    if (ax >= az) return [
      [a[2] * s, a[1] * s],
      [b[2] * s, b[1] * s],
      [c[2] * s, c[1] * s],
      [a[2] * s, a[1] * s],
    ]
    return [
      [a[0] * s, a[1] * s],
      [b[0] * s, b[1] * s],
      [c[0] * s, c[1] * s],
      [a[0] * s, a[1] * s],
    ]
  }

  /** 四边形（a→b→c→d 逆时针） */
  addQuad(a: V3, b: V3, c: V3, d: V3, uvs?: [number, number][]) {
    const u = uvs ?? this.autoUV(a, b, c)
    const i0 = this.pushVertex(a, u[0][0], u[0][1])
    const i1 = this.pushVertex(b, u[1][0], u[1][1])
    const i2 = this.pushVertex(c, u[2][0], u[2][1])
    const i3 = this.pushVertex(d, u[3] ? u[3][0] : u[0][0], u[3] ? u[3][1] : u[0][1])
    this.idx.push(i0, i1, i2, i0, i2, i3)
  }

  addTri(a: V3, b: V3, c: V3, uvs?: [number, number][]) {
    const u = uvs ?? this.autoUV(a, b, c)
    const i0 = this.pushVertex(a, u[0][0], u[0][1])
    const i1 = this.pushVertex(b, u[1][0], u[1][1])
    const i2 = this.pushVertex(c, u[2][0], u[2][1])
    this.idx.push(i0, i1, i2)
  }

  /** 共享顶点的平滑四边形（用于旋转体/管，法线连续） */
  addQuadShared(a: V3, b: V3, c: V3, d: V3, ua: [number, number], ub: [number, number], uc: [number, number], ud: [number, number]) {
    const i0 = this.pushVertex(a, ua[0], ua[1])
    const i1 = this.pushVertex(b, ub[0], ub[1])
    const i2 = this.pushVertex(c, uc[0], uc[1])
    const i3 = this.pushVertex(d, ud[0], ud[1])
    this.idx.push(i0, i1, i2, i0, i2, i3)
  }

  /** 多边形扇形封口（n 边形，凸） */
  addFan(pts: V3[], reverse = false, uvs?: [number, number][]) {
    const list = reverse ? [...pts].reverse() : pts
    if (list.length < 3) return
    const us: [number, number][] = uvs ?? this.autoUV(list[0], list[1], list[2])
    for (let i = 1; i < list.length - 1; i++) {
      this.addTri(list[0], list[i], list[i + 1], [
        us[0] ?? [0, 0],
        [us[1][0] + i * 0.1, us[1][1]],
        [us[2][0] + i * 0.1, us[2][1]],
      ])
    }
  }

  /** 立方体：center 为中心，size 为 (w,h,d) */
  addBox(center: V3, size: V3, uvScale?: number) {
    const [cx, cy, cz] = center
    const hx = size[0] / 2
    const hy = size[1] / 2
    const hz = size[2] / 2
    const x0 = cx - hx, x1 = cx + hx
    const y0 = cy - hy, y1 = cy + hy
    const z0 = cz - hz, z1 = cz + hz
    const s = uvScale ?? this.uvWorld
    const uvOf = (w: number, h: number): [number, number][] => [
      [0, 0],
      [w / s, 0],
      [w / s, h / s],
      [0, h / s],
    ]
    // +X
    this.addQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], uvOf(size[2], size[1]))
    // -X
    this.addQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], uvOf(size[2], size[1]))
    // +Y
    this.addQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], uvOf(size[0], size[2]))
    // -Y
    this.addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], uvOf(size[0], size[2]))
    // +Z
    this.addQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], uvOf(size[0], size[1]))
    // -Z
    this.addQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], uvOf(size[0], size[1]))
  }

  /** 棱柱：plan 为俯视多边形（x,z，逆时针），从 y0 拉伸到 y1 */
  addPrism(plan: [number, number][], y0: number, y1: number, caps = true) {
    const n = plan.length
    // 侧墙
    for (let i = 0; i < n; i++) {
      const p = plan[i]
      const q = plan[(i + 1) % n]
      this.addQuad([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]])
    }
    if (caps) {
      this.addFan(plan.map((p) => [p[0], y1, p[1]] as V3), false)
      this.addFan(plan.map((p) => [p[0], y0, p[1]] as V3), true)
    }
  }

  /** 沿平面轮廓扫掠（= 棱柱的别名，语义化用） */
  sweepPlan(plan: [number, number][], y0: number, y1: number, caps = true) {
    this.addPrism(plan, y0, y1, caps)
  }

  /** 旋转体：profile 为 (半径, 高度) 序列，绕 Y 轴，中心 (cx,cz) */
  addLathe(profile: [number, number][], segs: number, cx = 0, cz = 0, phiStart = 0, phiLength = Math.PI * 2) {
    const rings: number[][] = []
    for (let i = 0; i <= segs; i++) {
      const ang = phiStart + (phiLength * i) / segs
      const cos = Math.cos(ang)
      const sin = Math.sin(ang)
      const ring: number[] = []
      for (let j = 0; j < profile.length; j++) {
        const [r, y] = profile[j]
        ring.push(
          this.pushVertex([cx + r * cos, y, cz + r * sin], i / segs, j / (profile.length - 1)),
        )
      }
      rings.push(ring)
    }
    for (let i = 0; i < segs; i++) {
      for (let j = 0; j < profile.length - 1; j++) {
        const a = rings[i][j]
        const b = rings[i + 1][j]
        const c = rings[i + 1][j + 1]
        const d = rings[i][j + 1]
        this.idx.push(a, b, c, a, c, d)
      }
    }
  }

  /** 沿路径的方管（椽子、角梁、脊件用） */
  addTube(path: V3[], w: number, h: number, up: V3 = [0, 1, 0]) {
    if (path.length < 2) return
    const dir = new THREE.Vector3()
    const upV = new THREE.Vector3(up[0], up[1], up[2])
    const side = new THREE.Vector3()
    const realUp = new THREE.Vector3()
    const rings: number[][] = []
    for (let i = 0; i < path.length; i++) {
      const p0 = path[Math.max(0, i - 1)]
      const p1 = path[Math.min(path.length - 1, i + 1)]
      dir.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]).normalize()
      side.copy(dir).cross(upV).normalize()
      if (side.lengthSq() < 1e-8) side.set(1, 0, 0)
      realUp.copy(side).cross(dir).normalize()
      const p = path[i]
      const hw = w / 2
      const hh = h / 2
      const ring: number[] = []
      const corners: V3[] = [
        [p[0] - side.x * hw - realUp.x * hh, p[1] - side.y * hw - realUp.y * hh, p[2] - side.z * hw - realUp.z * hh],
        [p[0] + side.x * hw - realUp.x * hh, p[1] + side.y * hw - realUp.y * hh, p[2] + side.z * hw - realUp.z * hh],
        [p[0] + side.x * hw + realUp.x * hh, p[1] + side.y * hw + realUp.y * hh, p[2] + side.z * hw + realUp.z * hh],
        [p[0] - side.x * hw + realUp.x * hh, p[1] - side.y * hw + realUp.y * hh, p[2] - side.z * hw + realUp.z * hh],
      ]
      for (let k = 0; k < 4; k++) {
        const q = corners[k]
        ring.push(this.pushVertex(q, i / (path.length - 1), k / 4))
      }
      rings.push(ring)
    }
    for (let i = 0; i < rings.length - 1; i++) {
      for (let k = 0; k < 4; k++) {
        const a = rings[i][k]
        const b = rings[i][(k + 1) % 4]
        const c = rings[i + 1][(k + 1) % 4]
        const d = rings[i + 1][k]
        this.idx.push(a, d, c, a, c, b)
      }
    }
  }

  /**
   * 网格曲面（屋面主体）
   * @param nu,nv 网格数
   * @param f 返回 {p, uv, valid}；valid=false 的整格丢弃
   */
  addGrid(
    nu: number,
    nv: number,
    f: (u: number, v: number) => { p: V3; uv: [number, number]; valid: boolean },
  ) {
    const grid: ({ p: V3; uv: [number, number]; valid: boolean } | null)[][] = []
    for (let i = 0; i <= nu; i++) {
      const row: ({ p: V3; uv: [number, number]; valid: boolean } | null)[] = []
      for (let j = 0; j <= nv; j++) {
        row.push(f(i / nu, j / nv))
      }
      grid.push(row)
    }
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const a = grid[i][j]!
        const b = grid[i + 1][j]!
        const c = grid[i + 1][j + 1]!
        const d = grid[i][j + 1]!
        if (!a.valid || !b.valid || !c.valid || !d.valid) continue
        // 绕序：屋面朝上，取 a,c,b 保证法线向上
        this.addQuad(a.p, b.p, c.p, d.p, [a.uv, b.uv, c.uv, d.uv])
      }
    }
  }

  /** 平面多边形板（山花、博缝板、隔扇面板）：poly 在 (x,y)，沿 z 拉伸 */
  addPanelZY(poly: [number, number][], z: number, thickness: number, dir = 1) {
    const half = thickness / 2
    const zf = z + half * dir
    const zb = z - half * dir
    const pts = poly.map((p) => [p[0], p[1], zf] as V3)
    const back = poly.map((p) => [p[0], p[1], zb] as V3)
    this.addFan(pts, dir < 0)
    this.addFan(back, dir > 0)
    for (let i = 0; i < poly.length; i++) {
      const a = pts[i]
      const b = pts[(i + 1) % poly.length]
      const c = back[(i + 1) % poly.length]
      const d = back[i]
      if (dir > 0) this.addQuad(a, b, c, d)
      else this.addQuad(b, a, d, c)
    }
  }

  /** 平面多边形板（沿 x 拉伸，用于 x 面朝向的板） */
  addPanelXZ(poly: [number, number][], x: number, thickness: number, dir = 1) {
    const half = thickness / 2
    const xf = x + half * dir
    const xb = x - half * dir
    const pts = poly.map((p) => [xf, p[1], p[0]] as V3)
    const back = poly.map((p) => [xb, p[1], p[0]] as V3)
    this.addFan(pts, dir < 0)
    this.addFan(back, dir > 0)
    for (let i = 0; i < poly.length; i++) {
      const a = pts[i]
      const b = pts[(i + 1) % poly.length]
      const c = back[(i + 1) % poly.length]
      const d = back[i]
      if (dir > 0) this.addQuad(a, b, c, d)
      else this.addQuad(b, a, d, c)
    }
  }

  get triangleCount() {
    return this.idx.length / 3
  }

  /** 合并另一个 builder（可带变换），用于斜置构件（垂带、角梁、霸王拳） */
  append(other: MeshBuilder, matrix?: THREE.Matrix4) {
    const base = this.pos.length / 3
    if (matrix) {
      const v = new THREE.Vector3()
      for (let i = 0; i < other.pos.length; i += 3) {
        v.set(other.pos[i], other.pos[i + 1], other.pos[i + 2]).applyMatrix4(matrix)
        this.pos.push(v.x, v.y, v.z)
      }
      // 法线在 build() 时按位置统一重算，故此处不搬 nor
      this.nor.push(...new Array(other.pos.length).fill(0))
    } else {
      this.pos.push(...other.pos)
      this.nor.push(...other.nor)
    }
    this.uv.push(...other.uv)
    for (const i of other.idx) this.idx.push(i + base)
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.setIndex(this.idx)
    g.computeVertexNormals()
    g.computeBoundingSphere()
    return g
  }
}

/** 便捷：直接产出一个 Mesh */
export function meshOf(mb: MeshBuilder, mat: THREE.Material, name?: string): THREE.Mesh {
  const mesh = new THREE.Mesh(mb.build(), mat)
  if (name) mesh.name = name
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

/**
 * 四侧面显式 UV 的盒子（u 沿 x 长度 0..1，v 沿高度 0..1）
 * 用于"一张图 = 一扇门/一间枋"的贴图构件
 */
export function addUvBox(mb: MeshBuilder, center: V3, size: V3, uEnd = 1) {
  const [cx, cy, cz] = center
  const hx = size[0] / 2
  const hy = size[1] / 2
  const hz = size[2] / 2
  const x0 = cx - hx, x1 = cx + hx
  const y0 = cy - hy, y1 = cy + hy
  const z0 = cz - hz, z1 = cz + hz
  mb.addQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [[0, 0], [uEnd, 0], [uEnd, 1], [0, 1]])
  mb.addQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [[0, 0], [uEnd, 0], [uEnd, 1], [0, 1]])
  mb.addQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [[0, 0], [0.1, 0], [0.1, 1], [0, 1]])
  mb.addQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [[0, 0], [0.1, 0], [0.1, 1], [0, 1]])
  mb.addQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0])
  mb.addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1])
}

/** 圆（x,z 平面）多边形，用于柱础、鼓等 */
export function circlePlan(r: number, n = 20, cx = 0, cz = 0): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    out.push([cx + r * Math.cos(a), cz + r * Math.sin(a)])
  }
  return out
}

/** 矩形多边形（x,z） */
export function rectPlan(x0: number, z0: number, x1: number, z1: number): [number, number][] {
  return [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ]
}
