/**
 * 量柱头科挑尖梁的**纵向轮廓**：沿梁轴（three 局部 z）分箱，统计每个箱里的
 * 竖直范围（y）与横向宽度（x）。
 *
 * 目的：找出「梁头」到哪儿结束。渲染层要把梁拉到 `tail`，如果整根等比拉伸，
 * 梁头会被一起拉长 —— 斜度变缓、看上去「上下变窄」。正确做法是梁头保持原样，
 * 只从**等截面段**往里拉，所以必须先量出等截面段的起点 `zHead`。
 *
 * 用法：node scripts/analyze/probe-pbeam-profile.mjs
 */
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../..')

function parseGlb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('不是 GLB 文件')
  let off = 12
  let json = null
  let bin = null
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32LE(off)
    const type = buf.readUInt32LE(off + 4)
    const data = buf.subarray(off + 8, off + 8 + len)
    if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8'))
    else if (type === 0x004e4942) bin = data
    off += 8 + len
  }
  return { json, bin }
}

/** 读出所有 primitive 的 POSITION 三元组（mesh 局部坐标） */
function positions({ json, bin }) {
  const out = []
  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      const ai = prim.attributes?.POSITION
      if (ai === undefined) continue
      const acc = json.accessors[ai]
      const bv = json.bufferViews[acc.bufferView]
      if (acc.componentType !== 5126) continue // 只处理 float32
      const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0)
      const stride = bv.byteStride || 12
      for (let i = 0; i < acc.count; i++) {
        const o = base + i * stride
        out.push([bin.readFloatLE(o), bin.readFloatLE(o + 4), bin.readFloatLE(o + 8)])
      }
    }
  }
  return out
}

const BINS = 0
for (let style = 0; style < 6; style++) {
  const glb = parseGlb(readFileSync(resolve(root, `public/models/dg/pbeam-${style}.glb`)))
  const pts = positions(glb)
  const zMin = Math.min(...pts.map((p) => p[2]))
  const zMax = Math.max(...pts.map((p) => p[2]))
  // 按精确 z 切片（量化到 0.1 mm），统计每片的 y/x 范围
  const slices = new Map()
  for (const [x, y, z] of pts) {
    const k = Math.round(z * 10000)
    let s = slices.get(k)
    if (!s) slices.set(k, (s = { z: k / 10000, y0: Infinity, y1: -Infinity, x0: Infinity, x1: -Infinity, n: 0 }))
    s.n++
    s.y0 = Math.min(s.y0, y)
    s.y1 = Math.max(s.y1, y)
    s.x0 = Math.min(s.x0, x)
    s.x1 = Math.max(s.x1, x)
  }
  const list = [...slices.values()].sort((a, b) => b.z - a.z) // 檐外 → 室内
  const yMaxAll = Math.max(...list.map((b) => b.y1 - b.y0))
  const xMaxAll = Math.max(...list.map((b) => b.x1 - b.x0))
  // 等截面：y 与 x 都达到满值的那些切片连成一段，取它的**檐外端**作为 zHead
  const isFull = (b) => b.y1 - b.y0 >= yMaxAll - 2e-3 && b.x1 - b.x0 >= xMaxAll - 2e-3
  const fullIdx = list.map((b, i) => (isFull(b) ? i : -1)).filter((i) => i >= 0)
  const zHead = fullIdx.length ? list[Math.min(...fullIdx)].z : zMin
  console.log(`\n--- pbeam-${style}  z=${zMin.toFixed(3)}..${zMax.toFixed(3)}  满高 ${yMaxAll.toFixed(3)}  满宽 ${xMaxAll.toFixed(3)}  切面 ${list.length}`)
  console.log(`    等截面段 z=${zMin.toFixed(3)}..${zHead.toFixed(3)}（${(zHead - zMin).toFixed(3)} m）；梁头段 z=${zHead.toFixed(3)}..${zMax.toFixed(3)}（${(zMax - zHead).toFixed(3)} m）`)
  for (const b of list.slice(0, 22)) {
    console.log(
      `    z=${b.z.toFixed(3)}  高 ${(b.y1 - b.y0).toFixed(3)} [${b.y0.toFixed(3)}+]  宽 ${(b.x1 - b.x0).toFixed(3)}  (${b.n} 点)`,
    )
  }
}
console.log('\nPROBE_DONE')
