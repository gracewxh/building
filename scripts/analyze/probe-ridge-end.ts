/**
 * 戗脊端头（`ridge_end`）定位探针：打印戗脊线首末点、曲线起点切向、
 * 以及端头件实例矩阵的三轴（模型系 x/y/z，y 是进深、z 是标高）。
 *
 *   npx tsx scripts/analyze/probe-ridge-end.ts [roof_style] [DK]
 */
import { DEFAULT_BDATA, normalizeBData } from '../../src/core/spec/bdata'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { getRafterData } from '../../src/core/spec/rafter'
import { getGridData, getTileDim } from '../../src/core/spec/tile'
import { resolveDougong } from '../../src/core/spec/dougong'
import { getRidgeData } from '../../src/core/spec/ridge'
import { buildTileMesh, tileWidthReal } from '../../src/core/spec/tile-array'
import { buildRidgePieces, cornerCurveFrom } from '../../src/scene/ridge-geo'

const rs = Number(process.argv[2] ?? 5)
const dk = Number(process.argv[3] ?? 0.064)
const b = normalizeBData({ ...DEFAULT_BDATA, roof_style: rs, DK: dk } as never)
const pts = getPurlinPos(b)
const raf = getRafterData(b, pts)
const prof = resolveDougong(b).extend > 1e-9 ? pts.slice(1) : pts
const dim = getTileDim(b)
const grids = getGridData(b, raf, prof, dim) as never[]
const ridge = getRidgeData(b, prof, pts, raf, dim) as never[]
const meshes = (grids as any[]).map((g) => buildTileMesh(g))
const xi = (grids as any[]).findIndex((g) => g.direction === 'X')
const yi = (grids as any[]).findIndex((g) => g.direction === 'Y')
const wReal = tileWidthReal(meshes[xi >= 0 ? xi : 0])
const curve = cornerCurveFrom(meshes[xi], meshes[yi], dk, dim.tileHeight)
const f = (v: number) => v.toFixed(4)
console.log('roof_style', rs, 'DK', dk, 'grids', (grids as any[]).length, 'curve pts', curve.length)
console.log('curve[0..3]', curve.slice(0, 4).map((p) => p.map(f).join(',')).join(' | '))
console.log('curve tail', curve.slice(-2).map((p) => p.map(f).join(',')).join(' | '))
const t0 = [curve[1][0] - curve[0][0], curve[1][1] - curve[0][1], curve[2][2] * 0 + curve[1][2] - curve[0][2]]
const l0 = Math.hypot(t0[0], t0[1], t0[2]) || 1
console.log('tangent0', t0.map((v) => (v / l0).toFixed(4)).join(','))

// 端头件：看 ax / ay / az 三列（模型系）
const s = dim.tileScale
for (const pc of buildRidgePieces(ridge as never[], dim, wReal, curve)) {
  if (pc.node !== 'ridge_end') continue
  const e = pc.matrix.elements
  // world 列 → 模型向量（up(x,y,z)=[x,z,y]，故模型 = (world.x, world.z, world.y)）
  const vec = (c: number) => [e[c] / s, e[c + 2] / s, e[c + 1] / s].map(f).join(',')
  console.log('end at', [e[12], e[14], e[13]].map(f).join(', '), '| ex', vec(0), '| ey', vec(4), '| ez', vec(8))
}

const rc = (ridge as any[]).find((r) => r.type === 'ridge_corner')
console.log('ridge_corner', JSON.stringify({
  curvePts: rc?.curvePoints?.slice(0, 3).map((p: number[]) => p.map(f).join(',')),
  curveCount: rc?.curvePoints?.length,
  ridgeEndLength: rc?.ridgeEndLength,
  ridgeFrontLength: rc?.ridgeFrontLength,
  ridgeBackLength: rc?.ridgeBackLength,
  hasRidgeBefore: rc?.hasRidgeBefore,
  ridgeBeforeOffset: rc?.ridgeBeforeOffset,
  hasRidgeAfter: rc?.hasRidgeAfter,
  ridgeAfterOffset: rc?.ridgeAfterOffset,
  paoshouCount: rc?.paoshouCount,
  hasChuishou: rc?.hasChuishou,
  chuishouOffset: rc?.chuishouLocationOffset,
  taoshouLocation: rc?.taoshouLocation,
  taoshouRotation: rc?.taoshouRotation,
  mirrorAxis: rc?.mirrorAxis,
}))
