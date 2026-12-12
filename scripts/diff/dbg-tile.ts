/**
 * 单模板逐点对照（瓦面三条曲线）。
 * 用法：npx tsx scripts/diff/dbg-tile.ts 三间悬山
 */
import { readFileSync } from 'node:fs'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getGridData, getTileDim } from '../../src/core/spec/tile'

const DIR = process.env.GOLDEN ?? 'D:/tmp/golden-tile-full/samples'
const only = process.argv[2] ?? '三间悬山'
const s = JSON.parse(readFileSync(`${DIR}/${only}.json`, 'utf8'))
const call = s.calls['dataTile.getGridData']
for (const [ri, rec] of call.records.entries()) {
  const b = normalizeBData(rec.bdata ?? s.bdata)
  const dim = rec.args[3] as any
  const tileDim = {
    ...getTileDim(b),
    tileLength: dim.tile_length,
    tileScale: dim.tile_scale,
  }
  const mine = getGridData(b, rec.args[1] as any, (rec.args[2] as number[][]).map((a) => ({ x: a[0], y: a[1], z: a[2] })), tileDim)
  console.log(`\n===== ${only}#${ri} DK=${b.DK} rs=${b.roof_style} tl=${tileDim.tileLength} 起翘点=${JSON.stringify(b.roof_qiao_point)}`)
  console.log('  rafterPos:', JSON.stringify(rec.args[2]))
  for (let i = 0; i < rec.ret.length; i++) {
    const g = rec.ret[i]
    const m = mine[i]
    const f = (v: number) => v.toFixed(4)
    console.log(`  [${g.direction}] cols ${g.tile_cols}/${m.tileCols} rows ${g.tile_rows}/${m.tileRows}`)
    const names: Array<[string, number[][], number[][]]> = [
      ['tile', g.tile_curve.curve_points, m.tileCurve.curvePoints],
      ['side', g.side_curve.curve_points, m.sideCurve.curvePoints],
      ['eave', g.eave_curve.curve_points, m.eaveCurve.curvePoints],
    ]
    for (const [nm, a, c] of names) {
      console.log(`    ${nm} gold: ${a.map((p) => `(${p.map(f).join(',')})`).join(' ')}`)
      console.log(`    ${nm} mine: ${c.map((p) => `(${p.map(f).join(',')})`).join(' ')}`)
    }
  }
}
