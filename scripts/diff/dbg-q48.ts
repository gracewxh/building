/** 临时诊断：对比 golden 快照檩位（float32）与本实现 getPurlinPos 的 double 檩位 */
import { readFileSync } from 'node:fs'
import { normalizeBData, type BData } from '../../src/core/spec/bdata'
import { getPurlinPos } from '../../src/core/spec/purlin'

const NAMES = [
  '九间庑殿周围廊', '四出抱厦', '工字顶组合', '楼阁示例-D',
  '亭子-重檐', '楼阁示例-B', '楼阁示例-D', '三间庑殿带月台',
]

for (const name of NAMES) {
  const doc = JSON.parse(readFileSync(`docs/data/golden2/samples/${name}.json`, 'utf8'))
  const cp = doc.calls['dataPurlin.getPurlinPos']
  const cr = doc.calls['dataRafter.getRafterData']
  if (!cp || !cr) continue
  const purlins = new Map<string, number[][]>()
  for (const rec of cp.records) {
    const inst = (rec.stack?.[0] ?? '').split('#').pop() ?? ''
    purlins.set(inst, rec.ret as number[][])
  }
  const seen = new Set<string>()
  for (const rec of cr.records) {
    const inst = (rec.stack?.[0] ?? '').split('#').pop() ?? ''
    const raw = rec.bdata ?? doc.buildings?.[inst]?.bdata ?? doc.bdata
    if (!raw || seen.has(inst) || !purlins.has(inst)) continue
    seen.add(inst)
    const b: BData = normalizeBData(raw)
    const snap = purlins.get(inst)!
    const mine = getPurlinPos(b).map((p) => [p.x, p.y, p.z])
    // 找第一个 y 与快照第 2 个点接近的点，比较精度
    const g = snap[2]?.[1]
    const m = mine[2]?.[1]
    if (g === undefined || m === undefined) continue
    console.log(
      `${name}/${inst} dk=${b.DK.toPrecision(10)} snap.y=${g.toPrecision(17)} mine.y=${m.toPrecision(17)} Δ=${(m - g).toExponential(3)}`,
    )
  }
}
