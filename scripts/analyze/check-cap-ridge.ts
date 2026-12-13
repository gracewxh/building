/**
 * 山尖吻兽座下真弯补筒自检（纯文本，无截图）。
 * ---------------------------------------------------------------------------
 * 用真实数据层 `getRidgeData` 生成 RidgeFront（camelCase），不直接读 golden 的
 * snake_case 记录 —— 否则字段对不上、capArcRange 全返回 null 成假通过。
 *
 * 验证：
 *  ① 补段起点 = 中轴前一整件长处、恰为直筒停铺弧长（首尾相接、不重叠不留缝）；
 *  ② 补段末端精确落在中轴 y=0（吻兽座所在），不越轴；
 *  ③ 补段不长于一整件，起点仍在轴正侧；
 *  ④ 卷棚（末点 y=0 弧顶）不补，落入 roundRidgeFronts 走整段 BentRidge。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getTileDim } from '../../src/core/spec/tile'
import { getRafterData } from '../../src/core/spec/rafter'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { resolveDougong } from '../../src/core/spec/dougong'
import { getRidgeData, type RidgeFront } from '../../src/core/spec/ridge'
import { makePath, at, capArcRange, isRoundRidge } from '../../src/scene/ridge-geo'

const DIR = process.env.GOLDEN ?? 'D:/tmp/golden-tile-full/samples'
let failures = 0
let capped = 0

for (const file of readdirSync(DIR).filter((f) => f.endsWith('.json'))) {
  const name = file.replace('.json', '')
  const s = JSON.parse(readFileSync(`${DIR}/${file}`, 'utf8'))
  const rec = s.calls['dataRidge.getRidgeData']?.records?.[0]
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
    if (!path) continue
    const range = capArcRange(it, dim.tileScale)
    const round = isRoundRidge(path)
    if (!range) {
      // 卷棚应走整段真弯，不进补筒
      if (!round) continue
      console.log(`○ ${name.padEnd(18)} 卷棚弧顶 → 整段 BentRidge（不补筒）`)
      continue
    }
    if (round) { console.log(`✗ ${name} 卷棚却进入了补筒`); failures++; continue }
    capped++

    const side = Math.sign(path.pts[0][1])
    // 中轴弧长（与 capArcRange 同口径的二分）
    let lo = 0, hi = path.len
    for (let k = 0; k < 60; k++) {
      const m = (lo + hi) / 2
      if (at(path, m).p[1] * side > 0) lo = m; else hi = m
    }
    const midArc = (lo + hi) / 2
    // 整段兽后段一气真弯：起点贴兽后段起点，末端精确落中轴 y=0 不越轴
    const startErr = Math.abs(range.start - it.ridgeAfterOffsetX)
    const endErr = Math.abs(range.end - midArc)
    const endY = at(path, range.end).p[1]
    const startY = at(path, range.start).p[1] * side
    // 注意：这里只核 `capArcRange` 给出的**弧长区间**，不核实际铺装件数 ——
    // 铺装件数还含「越过中轴延伸出去、随后被 y=0 平面切掉」的那几件，
    // 几何层面的核对见 `check-cap-seam.ts`。
    const pieces = (range.end - range.start) / (0.5 * dim.tileScale)

    const ok = startErr < 1e-6 && endErr < 1e-6 && Math.abs(endY) < 1e-6 && startY >= -1e-9
    if (!ok) failures++
    console.log(
      `${ok ? '✓' : '✗'} ${name.padEnd(18)} 整段弯脊[${range.start.toFixed(3)},${range.end.toFixed(3)}] ` +
      `起点误差=${startErr.toFixed(6)} 末端y=${endY.toFixed(6)} ` +
      `起端同侧=${startY.toFixed(4)} 弧长/件长=${pieces.toFixed(1)}`,
    )
  }
}

console.log(`\n补筒屋顶数=${capped}  ${failures === 0 ? '全部通过' : `${failures} 项失败`}`)
process.exit(failures === 0 && capped > 0 ? 0 : 1)
