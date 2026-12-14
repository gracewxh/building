/** glb 顶点读取（无依赖，供各探针复用） */
import { readFileSync } from 'node:fs'

export type V3 = [number, number, number]

/** 极简 glb 读取：所有 primitive 的 POSITION，乘上节点累计矩阵（`local=true` 时不乘） */
export function readGlbPositions(file: string, opts?: { local?: boolean }): V3[] {
  const buf = readFileSync(file)
  const jsonLen = buf.readUInt32LE(12)
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'))
  const binStart = 20 + jsonLen + 8
  const bin = buf.subarray(binStart)

  const mul = (a: number[], b: number[]) => {
    const o = new Array(16).fill(0)
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++)
        for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]
    return o
  }
  const ident = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const nodeMatrix = (n: any): number[] => {
    if (n.matrix) return n.matrix.slice()
    const [tx, ty, tz] = n.translation ?? [0, 0, 0]
    const [qx, qy, qz, qw] = n.rotation ?? [0, 0, 0, 1]
    const [sx, sy, sz] = n.scale ?? [1, 1, 1]
    const xx = qx * qx
    const yy = qy * qy
    const zz = qz * qz
    const xy = qx * qy
    const xz = qx * qz
    const yz = qy * qz
    const wx = qw * qx
    const wy = qw * qy
    const wz = qw * qz
    return [
      (1 - 2 * (yy + zz)) * sx, 2 * (xy + wz) * sx, 2 * (xz - wy) * sx, 0,
      2 * (xy - wz) * sy, (1 - 2 * (xx + zz)) * sy, 2 * (yz + wx) * sy, 0,
      2 * (xz + wy) * sz, 2 * (yz - wx) * sz, (1 - 2 * (xx + yy)) * sz, 0,
      tx, ty, tz, 1,
    ]
  }
  const apply = (m: number[], p: V3): V3 => [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ]

  const out: V3[] = []
  const local = opts?.local === true
  const walk = (idx: number, parent: number[]) => {
    const n = json.nodes[idx]
    const m = local ? ident : mul(parent, nodeMatrix(n))
    if (n.mesh !== undefined) {
      for (const prim of json.meshes[n.mesh].primitives) {
        const acc = json.accessors[prim.attributes.POSITION]
        const bv = json.bufferViews[acc.bufferView]
        const stride = bv.byteStride ?? 12
        const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0)
        for (let i = 0; i < acc.count; i++) {
          const o = base + i * stride
          const p: V3 = [bin.readFloatLE(o), bin.readFloatLE(o + 4), bin.readFloatLE(o + 8)]
          out.push(apply(m, p))
        }
      }
    }
    for (const c of n.children ?? []) walk(c, m)
  }
  for (const s of json.scenes[json.scene ?? 0].nodes) walk(s, ident)
  return out
}

