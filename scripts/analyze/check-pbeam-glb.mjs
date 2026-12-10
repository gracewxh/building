/**
 * 校验 `pbeam-<style>.glb` 的顶点范围与 `src/core/spec/dg-beam.ts` 的
 * `PILLAR_BEAM` 表一致（表是 Blender 侧实测、GLB 是运行时真正读的东西，
 * 两者必须对得上，否则渲染层按表算的拉伸会错位）。
 *
 * 直接解析 GLB 的 JSON chunk：accessor 自带 POSITION 的 min/max，
 * 不需要装 GLTFLoader，也不需要浏览器。
 *
 * 用法：node scripts/analyze/check-pbeam-glb.mjs
 */
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../..')

/** 解析 GLB：返回 JSON chunk（chunk 数据按规范已 4 字节对齐，直接累加长度） */
function parseGlb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('不是 GLB 文件')
  let off = 12
  let json = null
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32LE(off)
    const type = buf.readUInt32LE(off + 4)
    if (type === 0x4e4f534a) json = JSON.parse(buf.subarray(off + 8, off + 8 + len).toString('utf8'))
    off += 8 + len
  }
  if (!json) throw new Error('GLB 里没有 JSON chunk')
  return json
}

/** 取 mesh 里所有 POSITION accessor 的 min/max 并集（mesh 局部坐标） */
function boundsOf(json) {
  const acc = json.accessors ?? []
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  let verts = 0
  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      const a = acc[prim.attributes?.POSITION]
      if (!a?.min || !a?.max) continue
      verts += a.count ?? 0
      for (let i = 0; i < 3; i++) {
        lo[i] = Math.min(lo[i], a.min[i])
        hi[i] = Math.max(hi[i], a.max[i])
      }
    }
  }
  return { lo, hi, verts }
}

// 表：three 局部系，z = −Blender y，y = Blender z
const EXPECT = [
  // [zOut, zIn, yLow, yHigh, xHalf]
  [0.4, -1.6, 0.096, 0.576, 0.16],
  [0.64, -1.6, 0.256, 0.856, 0.16],
  [0.9642, -1.6, 0.416, 1.136, 0.24],
  [0.9642, -1.6, 0.416, 1.136, 0.24],
  [1.1642, -1.6, 0.576, 1.422, 0.24],
  [0.8265, -1.6, 0.043, 1.245, 0.21],
]

const TOL = 2e-3
let bad = 0
for (let style = 0; style < 6; style++) {
  const path = resolve(root, `public/models/dg/pbeam-${style}.glb`)
  let json
  try {
    json = parseGlb(readFileSync(path))
  } catch (e) {
    console.log(`pbeam-${style} 读取失败：${e.message}`)
    bad++
    continue
  }
  const { lo, hi, verts } = boundsOf(json)
  // GLB 是 yup 导出，glTF 的 (x,y,z) 已经是 three 坐标 —— 直接比
  const [zOut, zIn, yLow, yHigh, xHalf] = EXPECT[style]
  const got = [hi[2], lo[2], lo[1], hi[1], Math.max(Math.abs(lo[0]), Math.abs(hi[0]))]
  const want = [zOut, zIn, yLow, yHigh, xHalf]
  const names = ['zOut', 'zIn', 'yLow', 'yHigh', 'xHalf']
  const diff = got.map((v, i) => Math.abs(v - want[i]))
  const ok = diff.every((d) => d <= TOL)
  const worst = Math.max(...diff)
  console.log(
    `pbeam-${style} ${ok ? 'OK ' : 'BAD'} 顶点 ${String(verts).padStart(4)} ` +
      names.map((n, i) => `${n}=${got[i].toFixed(4)}`).join(' ') +
      ` 最大偏差 ${worst.toFixed(4)}`,
  )
  if (!ok) {
    bad++
    console.log(`        期望 ${names.map((n, i) => `${n}=${want[i].toFixed(4)}`).join(' ')}`)
  }
}

console.log(bad === 0 ? '\n全部一致' : `\n${bad} 处不一致`)
process.exitCode = bad === 0 ? 0 : 1
