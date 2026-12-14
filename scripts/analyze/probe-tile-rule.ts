/**
 * 行列数口径反解：直接用 gold 记录里的 `tile_curve` / `side_curve` 点列算弧长与跨度，
 * 逐个判定 cols / rows 到底是 round 还是 floor、以及用的哪条曲线。
 *
 *   npx tsx scripts/analyze/probe-tile-rule.ts [样本目录]
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getGridData, getTileDim } from '../../src/core/spec/tile'

const DIR = process.argv[2] ?? process.env.GOLDEN ?? 'D:/tmp/golden-tile-full/samples'
const only = process.argv[3]
const f = (v: number) => (typeof v === 'number' ? v.toFixed(4) : '—')

const poly = (pts: number[][]) => {
  let n = 0
  for (let i = 1; i < pts.length; i++) {
    n += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2])
  }
  return n
}

const stat = { rowsFloor: 0, rowsRound: 0, rowsOther: 0, colsRound: 0, colsFloor: 0, colsOther: 0 }
const bad: string[] = []

for (const file of readdirSync(DIR).sort()) {
  if (!file.endsWith('.json') || file === 'summary.json') continue
  if (only && !file.includes(only)) continue
  const s = JSON.parse(readFileSync(join(DIR, file), 'utf8'))
  const call = s.calls?.['dataTile.getGridData']
  if (!call) continue
  for (const [ri, rec] of (call.records as any[]).entries()) {
    const b = normalizeBData(rec.bdata ?? s.bdata)
    const dim = { ...getTileDim(b), ...((rec.args?.[3] as any) ?? {}) }
    const L = dim.tileLength as number
    const tw = b.tile_width
    const qp = (rec.bdata?.roof_qiao_point ?? b.roof_qiao_point ?? [0, 0, 0]) as number[]
    const gold = (rec.ret as any[]) ?? []
    const prof = ((rec.args?.[2] as number[][]) ?? []).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
    const mine = getGridData(b, rec.args?.[1] as any[], prof, dim as any) as any[]
    for (const g of gold) {
      const d = g.direction as 'X' | 'Y'
      const tc = g.tile_curve?.curve_points as number[][]
      const sc = g.side_curve?.curve_points as number[][]
      const arcG = poly(tc)
      const arcM = (() => {
        const it = mine.find((x) => x.direction === d)
        return it ? poly(it.tileCurve.curvePoints as number[][]) : NaN
      })()
      const q = Math.abs(qp[d === 'X' ? 0 : 1])
      const colsQ = q / tw
      const spanG = d === 'X' ? Math.abs(sc[0][0]) : Math.abs(sc[0][1])
      const spanQ = spanG / tw
      const rowsFloor = Math.floor(arcG / L)
      const rowsRound = Math.round(arcG / L)
      const rows = g.tile_rows
      const lines = [
        `${s.template}#${ri}/${d}`,
        `rows gold=${rows} arcG/L=${f(arcG / L)} arcM/L=${f(arcM / L)} floorG=${rowsFloor} roundG=${rowsRound}`,
        `cols gold=${g.tile_cols} q/tw=${f(colsQ)} spanG/tw=${f(spanQ)} round(q)=${Math.round(colsQ)} floor(spanG)=${Math.floor(spanQ)}`,
      ]
      if (rows === rowsFloor) stat.rowsFloor++
      else if (rows === rowsRound) stat.rowsRound++
      else {
        stat.rowsOther++
        bad.push(lines.join('  ') + '  ← rows 两口径都不合')
      }
      if (Math.abs(arcG - arcM) > 2e-3) {
        bad.push(
          lines.join('  ') +
            `  ← 曲线不等长 nG=${tc.length} nM=${(mine.find((x) => x.direction === d)?.tileCurve.curvePoints ?? []).length}` +
            ` tailG=${f(tc[tc.length - 1]?.[2])} tailM=${f((() => { const c = mine.find((x) => x.direction === d)?.tileCurve.curvePoints as number[][] | undefined; return c ? c[c.length - 1]?.[2] : NaN })())}`,
        )
      }
      if (q > 1e-9) {
        if (g.tile_cols === Math.round(colsQ)) stat.colsRound++
        else if (g.tile_cols === Math.floor(colsQ)) {
          stat.colsFloor++
          bad.push(`${s.template}#${ri}/${d} cols gold=${g.tile_cols} q/tw=${f(colsQ)} spanG/tw=${f(spanQ)} ← floor 口径`)
        }
        else {
          stat.colsOther++
          bad.push(lines.join('  ') + '  ← cols 两口径都不合')
        }
      }
    }
  }
}
console.log('rows: floor ' + stat.rowsFloor + ' / round ' + stat.rowsRound + ' / 其他 ' + stat.rowsOther)
console.log('cols(有起翘点): round ' + stat.colsRound + ' / floor ' + stat.colsFloor + ' / 其他 ' + stat.colsOther)
console.log('\n' + bad.join('\n'))
