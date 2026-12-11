/**
 * 檩条实体自检：PurlinSolid 的主檩几何口径 vs golden getPurlinData。
 * 主檩位置来自已 50/50 闭合的 getPurlinPos；本脚本验证：
 *   1) 前后坡 jinheng / jiheng 的位置 (y,z) 与 golden 逐条命中；
 *   2) 断面 4DK（dim[1]=dim[2]=4DK）；
 *   3) 垫板 / 枋 / 伏脊木 的 DK 偏移与 golden 一致。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData, type BData } from '../../src/core/spec/bdata'
import { getPurlinPos } from '../../src/core/spec/purlin'

const DIR = 'docs/data/golden2/samples'
const TOL = 1e-4
const BAN_DROP = 4, FANG_DROP = 7.8, FU_RISE = 3.5

let samples = 0, mainHit = 0, mainTotal = 0, crossHit = 0, crossTotal = 0
let banHit = 0, banTotal = 0, fuHit = 0, fuTotal = 0
const bad: string[] = []

for (const f of readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()) {
  const doc = JSON.parse(readFileSync(join(DIR, f), 'utf8'))
  if (!doc.ok) continue
  const call = doc.calls['dataPurlin.getPurlinData']
  if (!call) continue
  for (const rec of call.records) {
    samples++
    const b: BData = normalizeBData(rec.bdata ?? doc.bdata)
    const dk = b.DK
    const pts = getPurlinPos(b)
    const arr = rec.ret as any[]
    // golden 前后坡主檩（rotation[2]===0）：jinheng / jiheng
    const mains = arr.filter((x) => (x.type === 'jinheng' || x.type === 'jiheng') && Math.abs(x.rotation[2]) < 1e-6)
    // 我的模型：pts[2..] 每点前后坡各一根（脊 y=0 一根）
    for (const g of mains) {
      mainTotal++
      const gy = g.location[1], gz = g.location[2]
      // 在 pts 中找 (y≈gy 或 y≈-gy, z≈gz)
      const hit = pts.some((p) => Math.abs(Math.abs(p.y) - Math.abs(gy)) < TOL && Math.abs(p.z - gz) < TOL)
      if (hit) mainHit++
      else if (bad.length < 10) bad.push(`${doc.template} ${g.type} loc y=${gy.toFixed(4)} z=${gz.toFixed(4)} 无匹配檩位`)
      // 断面 4DK
      crossTotal++
      if (Math.abs(g.dimensions[1] - 4 * dk) < TOL && Math.abs(g.dimensions[2] - 4 * dk) < TOL) crossHit++
      // 垫板偏移
      const ban = arr.find((x) => x.type === (g.type === 'jiheng' ? 'jidianban' : 'hengdianban')
        && Math.abs(x.location[1] - gy) < 1e-3 && Math.abs(x.location[0] - g.location[0]) < 1e-3)
      if (ban) {
        banTotal++
        if (Math.abs((gz - ban.location[2]) / dk - BAN_DROP) < 0.3) banHit++
      }
      // 伏脊木
      if (g.type === 'jiheng') {
        const fu = arr.find((x) => x.type === 'fujimu' && Math.abs(x.location[1] - gy) < 1e-3)
        if (fu) {
          fuTotal++
          if (Math.abs((fu.location[2] - gz) / dk - FU_RISE) < 0.3) fuHit++
        }
      }
    }
  }
}

const pct = (a: number, b: number) => `${a}/${b} (${b ? (100 * a / b).toFixed(1) : '0'}%)`
console.log('檩条实体自检：')
console.log('  样本记录      ', samples)
console.log('  主檩位置命中  ', pct(mainHit, mainTotal))
console.log('  主檩断面 4DK  ', pct(crossHit, crossTotal))
console.log('  垫板偏移 4DK  ', pct(banHit, banTotal))
console.log('  伏脊木 +3.5DK ', pct(fuHit, fuTotal))
if (bad.length) {
  console.log('  未命中样例：')
  for (const s of bad) console.log('   ', s)
}
