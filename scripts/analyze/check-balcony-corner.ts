/**
 * 平坐转角斗栱自检（`npm run check:balcony-corner`）
 *
 * 逐条读 golden2 的 `dataDougong.getDougongData`，对 roof_style=9 的实例核对：
 *   · 角科朵数 = 4；
 *   · 四角 x/y 与源码记录逐位一致；
 *   · 转角 rz = n·90°。
 *
 * 旧实现在渲染层把平坐 corner placement 全丢掉，布局层其实一直是对的；
 * 这里把 golden 口径钉死，防止再次以「资产库没有角科」为由删掉四角。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getDougongLayout } from '../../src/core/spec/dg-layout'

const DIR = process.env.GOLDEN ?? 'docs/data/golden2/samples'
let cases = 0
let passed = 0
const bad: string[] = []

for (const file of readdirSync(DIR).sort()) {
  if (!file.endsWith('.json')) continue
  const s = JSON.parse(readFileSync(join(DIR, file), 'utf8'))
  const call = s.calls?.['dataDougong.getDougongData']
  if (!call) continue

  for (const r of call.records) {
    if (String(r.bdata?.roof_style) !== '9') continue
    cases++
    const gold = (r.ret as any[]).filter((it) => it.type === 'corner')
    const mine = getDougongLayout(normalizeBData(r.bdata))
      .items.filter((it) => it.kind === 'corner')

    let worst = 0
    if (gold.length !== 4 || mine.length !== 4) {
      worst = Infinity
    } else {
      for (let i = 0; i < 4; i++) {
        worst = Math.max(
          worst,
          Math.abs(gold[i].location[0] - mine[i].x),
          Math.abs(gold[i].location[1] - mine[i].y),
          Math.abs(gold[i].rotation[2] - mine[i].rz),
        )
      }
    }
    if (worst <= 1e-4) passed++
    else bad.push(`${file}#${r.seq}: golden ${gold.length} 朵 / 实现 ${mine.length} 朵，最大误差 ${worst}`)
  }
}

console.log(`平坐角科：${passed}/${cases} 条 golden 记录命中`)
for (const b of bad) console.log('  FAIL ' + b)
if (cases === 0 || bad.length) process.exit(1)
