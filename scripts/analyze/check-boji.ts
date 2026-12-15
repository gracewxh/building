/**
 * 歇山博脊（山花下沿围脊）定位自检（`npm run check:boji`）
 *
 * 逐点比对 golden 的 `ridge_side.curve_points` 与 `getRidgeData` 输出，
 * 并核对山花彩画分界 `bojiTopZ` 与博脊脊顶同高。
 * 旧实现用「檩位剖面 0.62 处 + 3.1DK」近似，22 条 0% 命中。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeBData } from '../../src/core/spec/bdata'
import { clampShoushan, shoushanLimit } from '../../src/core/spec/purlin'
import { getRidgeData, bojiLoc, bojiTopZ } from '../../src/core/spec/ridge'
import { getTileDim } from '../../src/core/spec/tile'

const DIR = process.env.GOLDEN ?? 'docs/data/golden2/samples'
let total = 0, ok = 0
const bad: string[] = []

for (const file of readdirSync(DIR).sort()) {
  if (!file.endsWith('.json')) continue
  const s = JSON.parse(readFileSync(join(DIR, file), 'utf8'))
  const call = s.calls?.['dataRidge.getRidgeData']
  if (!call) continue
  const refs = new Map<string, any>()
  for (const c of Object.values(s.calls ?? {}) as any[]) {
    for (const r of c.records ?? []) if (r.ret_ref) refs.set(r.ret_ref, r.ret)
  }
  const deref = (v: any, d = 0): any =>
    v && typeof v === 'object' && '__ref__' in v && refs.has(v.__ref__) && d < 3
      ? deref(refs.get(v.__ref__), d + 1)
      : v

  for (const [i, r] of call.records.entries()) {
    const gold = (deref(r.ret) as any[]).find((x) => x.type === 'ridge_side')
    if (!gold) continue
    total++
    const b = normalizeBData(r.bdata ?? s.bdata)
    const rafterPos = (deref(r.args[1]) as number[][]).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
    const purlinPos = (deref(r.args[2]) as number[][]).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
    const rafterData = deref(r.args[3]) as any[]
    const dim = { ...getTileDim(b), ...(r.args[4] ?? {}) } as ReturnType<typeof getTileDim>
    const mine = getRidgeData(b, rafterPos, purlinPos, rafterData, dim).find((x) => x.type === 'ridge_side') as any
    let worst = 0
    const gp = gold.curve_points, mp = mine?.curvePoints ?? []
    if (gp.length !== mp.length) worst = Infinity
    else for (let k = 0; k < gp.length; k++) {
      for (let j = 0; j < 3; j++) worst = Math.max(worst, Math.abs(gp[k][j] - mp[k][j]))
    }
    const top = bojiTopZ(b, rafterPos, dim) - gp[0][2] - dim.ridgeFrontHeight
    if (worst <= 1e-4 && Math.abs(top) <= 1e-6) ok++
    else bad.push(`${file}#${i}: 点误差 ${worst.toExponential(2)}，彩画分界误差 ${top.toExponential(2)}`)
  }
}

/** 超限收山：源码在檩位层就地回写，博脊必须跟着限值走，不能继续外移/抬高 */
{
  const f = '五间歇山.json'
  const s = JSON.parse(readFileSync(join(DIR, f), 'utf8'))
  const refs = new Map<string, any>()
  for (const c of Object.values(s.calls ?? {}) as any[]) {
    for (const r of c.records ?? []) if (r.ret_ref) refs.set(r.ret_ref, r.ret)
  }
  const deref = (v: any, d = 0): any =>
    v && typeof v === 'object' && '__ref__' in v && refs.has(v.__ref__) && d < 3
      ? deref(refs.get(v.__ref__), d + 1)
      : v
  const r = s.calls['dataRidge.getRidgeData'].records[0]
  const b = normalizeBData(r.bdata ?? s.bdata)
  const rp = (deref(r.args[1]) as number[][]).map((a) => ({ x: a[0], y: a[1], z: a[2] }))
  const dim = getTileDim(b)
  const lim = shoushanLimit(b)
  const over = { ...b, shoushan: lim + 1 }
  const a = bojiLoc(over, rp, dim)
  const c = bojiLoc({ ...over, shoushan: clampShoushan(over) }, rp, dim)
  if (Math.abs(a.z - c.z) > 1e-9 || Math.abs(a.y - c.y) > 1e-9) {
    bad.push('超限收山：博脊未按 shoushanLimit 夹取')
  }
}

console.log(`歇山博脊自检：${ok}/${total} 条逐点命中 golden（含山花彩画分界）`)
for (const s of bad) console.log('  ✗', s)
if (ok !== total || bad.length) process.exit(1)
