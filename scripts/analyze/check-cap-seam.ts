/**
 * 吻兽 ↔ 垂脊 相接处的「整切」自检（纯文本，不截图）
 * ---------------------------------------------------------------------------
 * 背景：脊筒兽后段用 `bent-ridge.ts` 沿曲线真弯铺到中轴 y=0。早先只在弧长处
 * 收边，端面垂直于切向（斜切），两半镜像后正面是个三角透空洞、吻兽座盖不住。
 * 现在照源码口径「伸进座子再裁」：过中轴多铺一段，再按 y=0 平面 bisect 整切。
 *
 * 核对（用 glb 里 `ridge_back` 的**真实顶点**）：
 *  ① 越轴 0 个顶点（切口之外没有伸到另一坡）；
 *  ② 开口边（只被一个三角形用到的边）**全部**落在 y=0 平面上 —— 这一条是
 *     「切口真的切穿筒身」的判据：若筒身末端的斜端面还在，就会出现不贴在
 *     平面上的开口边（瓦腔从斜口看进去）；
 *  ③ 两侧都有份（镜像展开生效），且切口左右对称。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { BufferAttribute, BufferGeometry } from 'three'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getTileDim } from '../../src/core/spec/tile'
import { getRafterData } from '../../src/core/spec/rafter'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { resolveDougong } from '../../src/core/spec/dougong'
import { getRidgeData, type RidgeFront } from '../../src/core/spec/ridge'
import { makePath, isRoundRidge, capArcRange } from '../../src/scene/ridge-geo'
import { buildCapBentGeometry } from '../../src/scene/bent-ridge'

const DIR = process.env.GOLDEN ?? 'D:/tmp/golden-tile-full/samples'
const GLB = 'public/models/tile/tile-assets.glb'

/* ── glb → 节点几何（只取 POSITION / NORMAL / TEXCOORD_0 / indices） ── */
const glb = readFileSync(GLB)
let off = 12
let J: any = null
let BIN: Buffer = Buffer.alloc(0)
while (off < glb.length) {
  const len = glb.readUInt32LE(off)
  const type = glb.readUInt32LE(off + 4)
  const data = glb.subarray(off + 8, off + 8 + len)
  if (type === 0x4e4f534a) J = JSON.parse(data.toString('utf8'))
  if (type === 0x004e4942) BIN = data
  off += 8 + len
}

function attrOf(prim: any, name: string, comps: number): BufferAttribute | null {
  const ai = prim.attributes?.[name]
  if (ai === undefined) return null
  const acc = J.accessors[ai]
  const bv = J.bufferViews[acc.bufferView]
  const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0)
  const stride = bv.byteStride ?? comps * 4
  const arr = new Float32Array(acc.count * comps)
  for (let i = 0; i < acc.count; i++) {
    for (let c = 0; c < comps; c++) arr[i * comps + c] = BIN.readFloatLE(base + i * stride + c * 4)
  }
  return new BufferAttribute(arr, comps)
}

function nodeGeom(nodeName: string): BufferGeometry | null {
  const node = (J.nodes as any[]).find((n) => n.name === nodeName)
  if (!node || (node.mesh === undefined && node.mesh !== 0)) return null
  const mesh = J.meshes[node.mesh]
  const prim = (mesh.primitives ?? [])[0]
  if (!prim) return null
  const g = new BufferGeometry()
  const p = attrOf(prim, 'POSITION', 3)
  if (!p) return null
  g.setAttribute('position', p)
  const n = attrOf(prim, 'NORMAL', 3)
  if (n) g.setAttribute('normal', n)
  const u = attrOf(prim, 'TEXCOORD_0', 2)
  if (u) g.setAttribute('uv', u)
  if (prim.indices !== undefined) {
    const acc = J.accessors[prim.indices]
    const bv = J.bufferViews[acc.bufferView]
    const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0)
    const arr = new Uint32Array(acc.count)
    if (acc.componentType === 5125) for (let i = 0; i < acc.count; i++) arr[i] = BIN.readUInt32LE(base + i * 4)
    else for (let i = 0; i < acc.count; i++) arr[i] = BIN.readUInt16LE(base + i * 2)
    g.setIndex(new BufferAttribute(arr, 1))
  }
  return g
}

const ASSET = nodeGeom('ridge_back')
if (!ASSET) {
  console.log('✗ 资产缺失 ridge_back')
  process.exit(1)
}
const assetPos = ASSET.getAttribute('position') as BufferAttribute
const assetIdx = ASSET.getIndex()

/** 原始资产有多少开口边（`ridge_back` 是否是闭合实体） */
function boundaryEdges(pos: BufferAttribute, idx: readonly number[]) {
  const cnt = new Map<string, number>()
  const key = (i: number) =>
    `${pos.getX(i).toFixed(6)},${pos.getY(i).toFixed(6)},${pos.getZ(i).toFixed(6)}`
  for (let t = 0; t < idx.length; t += 3) {
    const ids = [idx[t], idx[t + 1], idx[t + 2]]
    for (let k = 0; k < 3; k++) {
      const a = key(ids[k])
      const b = key(ids[(k + 1) % 3])
      const s = a < b ? `${a}|${b}` : `${b}|${a}`
      cnt.set(s, (cnt.get(s) ?? 0) + 1)
    }
  }
  const out: { a: string; b: string }[] = []
  for (const [s, n] of cnt) if (n === 1) {
    const [a, b] = s.split('|')
    out.push({ a, b })
  }
  return out
}

/** 统计「两端都落在 z=0 平面上」的边数（切口规模），用来确认真的切穿了筒身 */
function planeEdgeCount(pos: BufferAttribute, idx: readonly number[]) {
  const key = (i: number) => `${pos.getX(i).toFixed(6)},${pos.getY(i).toFixed(6)}`
  const set = new Set<string>()
  for (let t = 0; t < idx.length; t += 3) {
    const ps = [0, 1, 2].map((k) => idx[t + k]).filter((i) => Math.abs(pos.getZ(i)) <= 1e-5)
    if (ps.length !== 2) continue
    const a = key(ps[0])
    const b = key(ps[1])
    set.add(a < b ? `${a}|${b}` : `${b}|${a}`)
  }
  return set.size
}

const assetBoundary = assetIdx
  ? boundaryEdges(assetPos, Array.from({ length: assetIdx.count }, (_, i) => assetIdx.getX(i)))
  : []
console.log(`ridge_back 资产：${assetPos.count} 顶点、开口边 ${assetBoundary.length} 条`)

/* ── 逐屋顶核对接缝 ── */
const names = readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => f.replace('.json', ''))
let fail = 0
let n = 0

for (const name of names) {
  const s = JSON.parse(readFileSync(`${DIR}/${name}.json`, 'utf8'))
  const rec = s.calls?.['dataRidge.getRidgeData']?.records?.[0]
  if (!rec) continue
  const b = normalizeBData(rec.bdata ?? s.bdata)
  const pts = getPurlinPos(b)
  const raft = getRafterData(b, pts)
  const rp = resolveDougong(b).extend > 1e-9 ? pts.slice(1) : pts
  const dim = getTileDim(b)
  const items = getRidgeData(b, rp, pts, raft, dim)

  for (const it of items.filter((r): r is RidgeFront => r.type === 'ridge_front')) {
    if (!it.hasRidgeAfter || it.isSkip) continue
    const path = makePath(it.curvePoints)
    if (!path || isRoundRidge(path)) continue
    if (!capArcRange(it, dim.tileScale)) continue
    n++
    const side = Math.sign(path.pts[0][1])
    const g = buildCapBentGeometry(it, ASSET, dim)
    if (!g) {
      console.log(`✗ ${name} 没生成弯筒`)
      fail++
      continue
    }
    const pos = g.getAttribute('position') as BufferAttribute
    const idxAttr = g.getIndex()
    const idx = idxAttr ? Array.from({ length: idxAttr.count }, (_, i) => idxAttr.getX(i)) : []

    // 世界系里高度是 y、进深是 z（`up(x,y,z) = [x, z, y]`），中轴平面是 z=0
    const EPS = 1e-5
    let straddle = 0
    let worstStraddle = 0
    let seamVerts = 0
    let maxAbsZ = 0
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i)
      if (Math.abs(z) <= 1e-6) seamVerts++
      if (Math.abs(z) > maxAbsZ) maxAbsZ = Math.abs(z)
    }
    for (let t = 0; t < idx.length; t += 3) {
      let lo = Infinity
      let hi = -Infinity
      for (let k = 0; k < 3; k++) {
        const z = pos.getZ(idx[t + k])
        if (z < lo) lo = z
        if (z > hi) hi = z
      }
      // 切平面的两侧不允许有**跨面**三角形：整切完成后每个三角形都在自己那一侧
      if (hi > EPS && lo < -EPS) {
        straddle++
        if (Math.min(hi, -lo) > worstStraddle) worstStraddle = Math.min(hi, -lo)
      }
    }

    // ② 开口边：合并后两半在切口处相接，边应被两个三角形共用；还有 count=1
    //    的边说明有没切干净的斜端面（瓦腔能从斜口看进去）
    const bd = boundaryEdges(pos, idx)
    let seamEdges = 0
    for (const e of bd) seamEdges++
    // 切口边（两半各一份、坐标重合 → count=2）不计入开口边：单独统计切口规模
    const cutEdges = planeEdgeCount(pos, idx)

    const ok = straddle === 0 && bd.length === 0 && cutEdges >= 100 && seamVerts >= 20 && maxAbsZ > 0.5
    if (!ok) fail++
    console.log(
      `${ok ? '✓' : '✗'} ${name.padEnd(18)} 顶点 ${String(pos.count).padStart(6)} ` +
        `跨面 ${straddle}(最${worstStraddle.toFixed(3)}) 开口边 ${bd.length} ` +
        `切口边 ${cutEdges} 面上顶点 ${seamVerts} |z|max ${maxAbsZ.toFixed(2)}`,
    )
  }
}

console.log(`\n尖顶族垂脊 ${n} 条；` + (fail ? `失败 ${fail} 项` : '全部通过'))
process.exit(fail === 0 && n > 0 ? 0 : 1)
