/**
 * 瓦面网格差分：`buildTileMesh` vs 几何节点 BuildTileGrid 的真实输出
 *
 * 黄金来源：`scripts/blender/probe-tilegrid-real.py` 用真实曲线跑 BuildTileGrid，
 * 把顶点写到 `<dir>/<模板>.json`。本脚本读同一份 golden 记录、自己算网格、逐点比。
 *
 * 用法：
 *   node scripts/blender/probe-tilegrid-real.py 先产出 `<out>.json`
 *   npx tsx scripts/diff/verify-tilegrid.ts <golden.json> <blender-out.json>
 */
import { readFileSync } from 'node:fs'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getGridData, getTileDim } from '../../src/core/spec/tile'
import { buildTileMesh } from '../../src/core/spec/tile-array'

const goldenPath = process.argv[2]
const blenderPath = process.argv[3]
if (!goldenPath || !blenderPath) throw new Error('需要两个参数：golden.json 与 blender 输出')

const s = JSON.parse(readFileSync(goldenPath, 'utf8'))
const b = normalizeBData(s.bdata)
const dim = getTileDim(b)
const bref = JSON.parse(readFileSync(blenderPath, 'utf8'))
const direction = (bref.direction ?? 'X') as 'X' | 'Y'
const recI = 0

const rec = s.calls['dataTile.getGridData'].records[recI]
const rafterPos = (rec.args[2] as number[][]).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
const items = getGridData(b, rec.args[1], rafterPos, dim)
const item = items.find((g) => g.direction === direction)
if (!item) throw new Error(`没有 ${direction} 向网格`)
const mesh = buildTileMesh(item)
const gold: number[][] = bref.verts

console.log(
  `网格 ${mesh.cols}×${mesh.rows} = ${mesh.cols * mesh.rows} 点；golden ${gold.length} 点`,
)
if (gold.length !== mesh.cols * mesh.rows) {
  console.log(`✗ 点数不符：${mesh.cols * mesh.rows} vs ${gold.length}`)
}

// blender 输出的顶点是「减掉 curveOrigin」后的局部坐标；`buildTileMesh` 给的是世界系
const eaveFirst = item.eaveCurve.bezierPoints?.[0]?.[0] ?? item.eaveCurve.curvePoints[0]
const ox = eaveFirst[0]
const oy = eaveFirst[1]
const oz = eaveFirst[2]
let maxD = 0
let maxAt = ''
const rows = Math.min(mesh.rows, Math.floor(gold.length / mesh.cols))
const stats: number[] = []
for (let j = 0; j < rows; j++) {
  for (let i = 0; i < mesh.cols; i++) {
    const m = mesh.verts[j][i]
    const g = gold[j * mesh.cols + i]
    const d = Math.hypot(m[0] - ox - g[0], m[1] - oy - g[1], m[2] - oz - g[2])
    stats.push(d)
    if (d > maxD) {
      maxD = d
      maxAt = `r${j}c${i} mine=${m.map((v) => v.toFixed(4))} gold=${g.map((v) => v.toFixed(4))}`
    }
  }
}
stats.sort((a, b) => a - b)
const mean = stats.reduce((a, b) => a + b, 0) / stats.length
console.log(`残差  mean ${mean.toFixed(5)} m  p95 ${stats[Math.floor(stats.length * 0.95)].toFixed(5)}  max ${maxD.toFixed(5)}`)
if (maxD > 1e-6) console.log('  最大点:', maxAt)
console.log('curveOrigin 参考:', eaveFirst.map((v: number) => v.toFixed(4)))
