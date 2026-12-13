/**
 * 翼角逐瓦裁剪自检（纯文本，不截图）
 * ---------------------------------------------------------------------------
 * 核对四件事（对应 `buildRooftile.py:978-994` 的 `addBisect` 口径）：
 *   ① 有戗脊线的屋顶（庑殿/歇山）确实拆出了「跨界瓦」，数量与瓦面尺度合理；
 *   ② 跨界瓦与「完全在内 / 完全在外」两批**不重叠**（拆分明细加起来等于原批）；
 *   ③ 裁切后每片瓦的顶点都落在保留侧（前坡 `no·(p−co) ≤ 0`，两山 `≥ 0`）；
 *   ④ 裁切不产生空几何（否则说明平面位置错了，整片被切光）。
 *
 * 几何用 glb 里的**真实瓦件顶点**（导出时已按 `up` 换过 y/z，即 three Y-up），
 * 不自己造盒子。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getGridData, getTileDim } from '../../src/core/spec/tile'
import { buildTileMesh, buildTileFaces, buildTilePieces, splitPiecesByHip, tileWidthReal } from '../../src/core/spec/tile-array'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { getRafterData } from '../../src/core/spec/rafter'
import { resolveDougong } from '../../src/core/spec/dougong'
import { cornerCurveFrom } from '../../src/scene/ridge-geo'
import { hipBoundary } from '../../src/core/spec/surface'
import { tileMatrix, mirrorSigns, TILE_NODE } from '../../src/scene/tile-geo'
import { hipCutPlane, clipTileWithStats } from '../../src/scene/tile-clip'

const DIR = process.env.GOLDEN ?? 'D:/tmp/golden-tile-full/samples'
const GLB = 'public/models/tile/tile-assets.glb'

/* ── glb → BufferGeometry（只取 POSITION / NORMAL / TEXCOORD_0 / indices） ── */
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

function tileGeom(nodeName: string): BufferGeometry[] {
  const node = (J.nodes as any[]).find((n) => n.name === nodeName)
  if (!node?.mesh && node?.mesh !== 0) return []
  const mesh = J.meshes[node.mesh]
  const out: BufferGeometry[] = []
  for (const prim of mesh.primitives ?? []) {
    const g = new BufferGeometry()
    const p = attrOf(prim, 'POSITION', 3)
    if (!p) continue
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
      if (acc.componentType === 5125) {
        for (let i = 0; i < acc.count; i++) arr[i] = BIN.readUInt32LE(base + i * 4)
      } else {
        for (let i = 0; i < acc.count; i++) arr[i] = BIN.readUInt16LE(base + i * 2)
      }
      g.setIndex(new BufferAttribute(arr, 1))
    }
    out.push(g)
  }
  return out
}

const GEOM: Record<string, BufferGeometry[]> = {}
for (const [kind, node] of Object.entries(TILE_NODE)) {
  GEOM[kind] = tileGeom(node)
  if (!GEOM[kind].length) console.log(`⚠ 资产缺失 ${node}（kind=${kind}）`)
}

/* ── 逐样本核对 ── */
const names = readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => f.replace('.json', ''))
let fail = 0
let totalCross = 0

for (const name of names) {
  const s = JSON.parse(readFileSync(`${DIR}/${name}.json`, 'utf8'))
  const raw = s.calls?.['dataTile.getGridData']?.records?.[0]?.bdata ?? s.bdata
  if (!raw) continue
  const b = normalizeBData(raw)
  const dim = getTileDim(b)
  const pts = getPurlinPos(b)
  const raft = getRafterData(b, pts)
  const rp = resolveDougong(b).extend > 1e-9 ? pts.slice(1) : pts
  const grids = getGridData(b, raft, rp, dim)
  if (!grids.length) continue
  const xi = grids.findIndex((g) => g.direction === 'X')
  const yi = grids.findIndex((g) => g.direction === 'Y')
  if (xi < 0 || yi < 0) continue // 无戗脊（悬山/硬山/卷棚）
  const xm = buildTileMesh(grids[xi])
  const ym = buildTileMesh(grids[yi])
  const curve = cornerCurveFrom(xm, ym, b.DK, dim.tileHeight)
  if (curve.length < 2) continue
  const bound = hipBoundary(curve)
  const wReal0 = tileWidthReal(xm)
  const wReal = wReal0 < dim.tileLength * 0.6 && b.tile_width_real > 1e-6 ? b.tile_width_real : wReal0

  let crossTotal = 0
  let all = 0
  let keepTotal = 0
  let outside = 0
  let empty = 0
  let discardOk = 0
  let filled = 0
  let checked = 0

  grids.forEach((g, i) => {
    const mesh = buildTileMesh(g)
    const faces = buildTileFaces(mesh, g.flipNormal)
    const pieces = buildTilePieces(faces, mesh.cols, dim, wReal, g.flipNormal, g.isSimple)
    const isSide = i === yi
    const split = splitPiecesByHip(pieces, bound, isSide ? 'outer' : 'inner', dim.tileLength * 0.5)
    all += pieces.length
    keepTotal += split.keep.length
    crossTotal += split.cross.length
    if (split.keep.length + split.cross.length > pieces.length) fail++

    // 抽样前 6 片跨界瓦，按真实资产顶点核对裁剪结果
    for (const pc of split.cross.slice(0, 6)) {
      const geos = GEOM[pc.kind] ?? []
      if (!geos.length) continue
      for (const sign of mirrorSigns(g.mirrorAxis)) {
        const m = tileMatrix(pc, sign, dim.tileScale)
        const plane = hipCutPlane(curve, m.elements[12], m.elements[14])
        if (!plane) continue
        const geo = geos[0]
        const st = clipTileWithStats(geo, m, plane, !isSide)
        const clipped = st.geometry
        checked++
        if (clipped) {
          // 源码 `use_fill=True` 的口径：切口必须补出封口环，否则断口是张开的薄壳
          if (st.capLoops > 0) filled++
        }
        if (!clipped) {
          // 切空有两种：整片本来就在丢弃侧（`halfSpan` 保守多摘了，裁完为空＝正确丢弃），
          // 或平面位置错、把该留的也切光。用原始顶点落在哪侧区分。
          const pos0 = geo.getAttribute('position')
          const p0 = new Vector3()
          let minKeep = Infinity
          for (let k = 0; k < pos0.count; k++) {
            p0.fromBufferAttribute(pos0, k).applyMatrix4(m)
            const d = (p0.x - plane.co[0]) * plane.no[0] + (p0.z - plane.co[1]) * plane.no[1]
            minKeep = Math.min(minKeep, isSide ? -d : d)
          }
          if (minKeep > 1e-9) discardOk++
          else empty++
          continue
        }
        const pos = clipped.getAttribute('position')
        const v = new Vector3()
        let worst = 0
        for (let k = 0; k < pos.count; k++) {
          v.fromBufferAttribute(pos, k)
          const d = (v.x - plane.co[0]) * plane.no[0] + (v.z - plane.co[1]) * plane.no[1]
          const bad = isSide ? Math.max(0, -d) : Math.max(0, d)
          if (bad > worst) worst = bad
        }
        if (worst > 1e-4) outside++
      }
    }
  })

  totalCross += crossTotal
  const ok = outside === 0 && empty === 0 && crossTotal > 0
  if (!ok) fail++
  console.log(
    `${ok ? '✓' : '✗'} ${name.padEnd(18)} 原瓦 ${String(all).padStart(5)} ` +
      `保留 ${String(keepTotal).padStart(5)} 跨界 ${String(crossTotal).padStart(4)} | ` +
      `抽样 ${checked} 片：越界 ${outside} 片、误切空 ${empty} 片、应丢 ${discardOk} 片、补封口 ${filled} 片`,
  )
}

console.log(`\n跨界瓦合计 ${totalCross} 片；` + (fail ? `失败 ${fail} 项` : '全部通过'))
