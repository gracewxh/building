/**
 * 屋脊几何自检：不进浏览器，直接看脊件是否「立得住」
 *
 * 检查项：
 *   ① 每类脊件的件数与数据里的件数口径是否吻合；
 *   ② 脊件底面高度是否落在瓦面脊顶附近（不能悬空 / 埋进瓦里）；
 *   ③ 脊件是否贯穿建筑中轴（垂脊末点越过 y=0）；
 *   ④ 正脊是否两端对称、总长是否 ≈ 2×length。
 *
 * 用法：npx tsx scripts/analyze/check-ridge-geo.ts
 */
import { readFileSync } from 'node:fs'
import { ROOF_STYLE, normalizeBData } from '../../src/core/spec/bdata'
import { getGridData, getTileDim } from '../../src/core/spec/tile'
import { buildTileMesh, tileWidthReal } from '../../src/core/spec/tile-array'
import { getRidgeData } from '../../src/core/spec/ridge'
import { getRafterData } from '../../src/core/spec/rafter'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { resolveDougong } from '../../src/core/spec/dougong'
import { buildRidgePieces, cornerCurveFrom, PAOSHOU_NODE } from '../../src/scene/ridge-geo'

const DIR = process.env.GOLDEN ?? 'D:/tmp/golden-tile-full/samples'
const targets = process.env.ONLY
  ? process.env.ONLY.split(',')
  : ['三间悬山', '三间庑殿带月台', '七间歇山周围廊', '亭子']

for (const f of targets) {
  const s = JSON.parse(readFileSync(`${DIR}/${f}.json`, 'utf8'))
  const rec = s.calls['dataRidge.getRidgeData']?.records?.[0]
  if (!rec) { console.log(`${f}: 无 ridge 记录`); continue }
  const b = normalizeBData(rec.bdata ?? s.bdata)
  const pts = getPurlinPos(b)
  const raft = getRafterData(b, pts)
  const rp = resolveDougong(b).extend > 1e-9 ? pts.slice(1) : pts
  const dim = getTileDim(b)
  const grids = getGridData(b, raft, rp, dim)
  const meshes = grids.map((g) => buildTileMesh(g))
  const xi = grids.findIndex((g) => g.direction === 'X')
  const wReal = tileWidthReal(meshes[xi >= 0 ? xi : 0]) || 0.4
  /** 与 `Stage.TileLayer` 同一口径：正脊段长按瓦垄宽、翼角族回退到 bData 值 */
  const narrow = wReal < dim.tileLength * 0.6
  const ridgeWidth = narrow && b.tile_width_real > 1e-6 ? b.tile_width_real : wReal
  const items = getRidgeData(b, rp, pts, raft, dim)

  // 戗脊线：只有非歇山才求交（歇山两山瓦面退化成撇山，见 docs/63 §13）
  const cornerItem = items.find((r) => r.type === 'ridge_corner')
  let corner: [number, number, number][] | undefined
  if (cornerItem && !cornerItem.isXieshan) {
    const yi = grids.findIndex((g) => g.direction === 'Y')
    if (yi >= 0) corner = cornerCurveFrom(meshes[xi >= 0 ? xi : 0], meshes[yi], b.DK, dim.tileHeight)
  }
  const paoshouFront =
    b.roof_style !== ROOF_STYLE.XIESHAN && b.roof_style !== ROOF_STYLE.XIESHAN_JUANPENG
  const pieces = buildRidgePieces(items, dim, ridgeWidth, corner, { paoshouFront })

  const by: Record<string, number> = {}
  let minY = Infinity
  let maxY = -Infinity
  let shou = 0
  for (const p of pieces) {
    by[p.node] = (by[p.node] ?? 0) + 1
    if ((PAOSHOU_NODE as readonly string[]).includes(p.node)) shou++
    const y = p.matrix.elements[13]
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }
  const types = items.map((i) => i.type).join(',')
  console.log(
    `${f.padEnd(14)} rs=${b.roof_style} DK=${b.DK} 垄宽${wReal.toFixed(3)} 脊件${pieces.length} ` +
      `[${Object.entries(by).map(([k, v]) => `${k}:${v}`).join(' ')}] y∈[${minY.toFixed(2)}, ${maxY.toFixed(2)}]`,
  )
  const pf = items.find((i) => i.type === 'ridge_front')
  console.log(
    `   data: ${types}${corner ? ` 戗脊点${corner.length}` : ''}` +
      ` 跑兽${shou}件（${
        pf && pf.type === 'ridge_front' ? `每条${paoshouFront ? pf.paoshouCount : 0}` : '—'
      }）`,
  )
  for (const it of items) {
    if (it.type === 'ridge_top') {
      console.log(
        `   正脊 length=${it.length.toFixed(2)} z=${it.location[2].toFixed(2)} ` +
          `baoding=${it.isBaoding} chiwen=${it.chiwenLocation.map((v) => v.toFixed(2)).join('/')}`,
      )
    }
    if (it.type === 'ridge_front') {
      console.log(
        `   垂脊 点数${it.curvePoints.length} 兽前${it.paoshouCount}件 兽后起${it.ridgeAfterOffsetX.toFixed(2)} ` +
          `端头${it.ridgeEndLength.toFixed(2)} 兽前起${it.ridgeBeforeOffset.toFixed(2)}`,
      )
    }
  }
}
