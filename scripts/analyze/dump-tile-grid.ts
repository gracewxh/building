/**
 * 瓦面网格摘要：逐方向打印 cols/rows、tile_curve 与 side_curve 的首末点、弧长，
 * 用来 A/B 两次改动的几何差异（不依赖黄金库）。
 *
 *   npx tsx scripts/analyze/dump-tile-grid.ts [roof_style] [DK]
 */
import { DEFAULT_BDATA, normalizeBData } from '../../src/core/spec/bdata'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { getRafterData } from '../../src/core/spec/rafter'
import { getGridData, getTileDim } from '../../src/core/spec/tile'
import { resolveDougong } from '../../src/core/spec/dougong'

const rs = Number(process.argv[2] ?? 2)
const dk = Number(process.argv[3] ?? 0.064)
const f = (v: number) => (typeof v === 'number' ? v.toFixed(4) : '—')
const b = normalizeBData({ ...DEFAULT_BDATA, roof_style: rs, DK: dk } as never)
const pts = getPurlinPos(b)
const raf = getRafterData(b, pts)
const dg = resolveDougong(b)
const prof = dg.extend > 1e-9 ? pts.slice(1) : pts
const dim = getTileDim(b)
const items = getGridData(b, raf, prof, dim) as never[]

for (const it of items as any[]) {
  const tc = it.tileCurve.curvePoints as number[][]
  const sc = it.sideCurve.curvePoints as number[][]
  const len = (a: number[][]) => {
    let s = 0
    for (let i = 1; i < a.length; i++) s += Math.hypot(a[i][0] - a[i - 1][0], a[i][1] - a[i - 1][1], a[i][2] - a[i - 1][2])
    return s
  }
  console.log(
    it.direction, 'cols', it.tileCols, 'rows', it.tileRows,
    '| tile', tc.length, 'pts len', f(len(tc)),
    'end', tc[tc.length - 1].map(f).join(','),
    '| side', sc.length, 'pts len', f(len(sc)),
    'end', sc[sc.length - 1].map(f).join(','),
  )
}
