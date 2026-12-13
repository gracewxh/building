/**
 * 探测各 spec 函数实际读取的 BData 字段（Proxy 拦截属性读取）。
 *
 * 对 golden2 全部样本跑一遍取并集，覆盖条件分支（如 rs=5 才读 luding_rafterspan）。
 * 输出用于生成 src/core/spec/deps.ts，供渲染层做细粒度 useMemo 依赖。
 *
 * 用法：npx tsx scripts/analyze/probe-spec-deps.ts
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import {
  normalizeBData,
  getFloorGrid,
  getPurlinPos,
  getRafterData,
  getCornerRafterData,
  getTaimingData,
  getStepData,
  getPillarData,
  getDougongLayout,
  getDgFangData,
  getBeamData,
  getUpperFrameData,
  getPingzuoData,
  getEfangData,
  getBawangquanData,
  getJinfangData,
  getQuetiData,
  getWangbanData,
  getGridData,
  getRidgeData,
  getTileDim,
  roofOrigin,
  resolveDougong,
  purlinStepCount,
  type BData,
} from '../../src/core/spec/index'

const dir = 'docs/data/golden2/samples'
const samples: BData[] = []
for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
  const d = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'))
  // getRafterData 记录里带各自的 bdata
  for (const r of d.calls?.['dataRafter.getRafterData']?.records ?? []) {
    if (r.bdata) samples.push(normalizeBData(r.bdata))
  }
}
if (!samples.length) samples.push(normalizeBData({}))

function probe(name: string, fn: (b: BData) => unknown) {
  const keys = new Set<string>()
  for (const src of samples) {
    const proxy = new Proxy(src, {
      get(t, k) {
        if (typeof k === 'string') keys.add(k)
        return t[k as keyof BData]
      },
    })
    try {
      fn(proxy)
    } catch {
      // 某些样本不满足特定分支前提，跳过
    }
  }
  return keys
}

const targets: [string, (b: BData) => unknown][] = [
  ['getFloorGrid', (b) => getFloorGrid(b)],
  ['getPurlinPos', (b) => getPurlinPos(b)],
  ['purlinStepCount', (b) => purlinStepCount(b)],
  ['resolveDougong', (b) => resolveDougong(b)],
  ['roofOrigin', (b) => roofOrigin(b)],
  ['getRafterData', (b) => getRafterData(b, getPurlinPos(b))],
  ['getTaimingData', (b) => getTaimingData(b, getFloorGrid(b).netX, getFloorGrid(b).netY)],
  ['getStepData', (b) => getStepData(b, getFloorGrid(b).netX, getFloorGrid(b).netY)],
  ['getPillarData', (b) => getPillarData(b, getFloorGrid(b).netX, getFloorGrid(b).netY)],
  ['getDougongLayout', (b) => getDougongLayout(b)],
  ['getDgFangData', (b) => getDgFangData(b)],
  ['getBeamData', (b) => getBeamData(b)],
  ['getUpperFrameData', (b) => getUpperFrameData(b)],
  ['getPingzuoData', (b) => getPingzuoData(b)],
  ['getEfangData', (b) => getEfangData(b, getFloorGrid(b).netX, getFloorGrid(b).netY)],
  ['getBawangquanData', (b) => getBawangquanData(b, getFloorGrid(b).netX, getFloorGrid(b).netY)],
  ['getJinfangData', (b) => getJinfangData(b, getFloorGrid(b).netX, getFloorGrid(b).netY)],
  ['getQuetiData', (b) => getQuetiData(b, getFloorGrid(b).netX, getFloorGrid(b).netY)],
  ['getWangbanData', (b) => {
    const pts = getPurlinPos(b)
    const base = getRafterData(b, pts)
    // 望板的第 2 入参是 rafterPos：有挑檐桁时去掉第 1 点
    const rafterPos = resolveDougong(b).extend > 1e-9 ? pts.slice(1) : pts
    const corner = getCornerRafterData(b, pts, base)
    return getWangbanData(b, rafterPos, base, corner)
  }],
  ['getCornerRafterData', (b) => {
    const pts = getPurlinPos(b)
    const base = getRafterData(b, pts)
    return getCornerRafterData(b, pts, base)
  }],
  ['getGridData', (b) => {
    const pts = getPurlinPos(b)
    const base = getRafterData(b, pts)
    const rafterPos = resolveDougong(b).extend > 1e-9 ? pts.slice(1) : pts
    return getGridData(b, base, rafterPos, getTileDim(b))
  }],
  ['getRidgeData', (b) => {
    const pts = getPurlinPos(b)
    const base = getRafterData(b, pts)
    const rafterPos = resolveDougong(b).extend > 1e-9 ? pts.slice(1) : pts
    return getRidgeData(b, rafterPos, pts, base, getTileDim(b))
  }],
]

const result: Record<string, string[]> = {}
for (const [name, fn] of targets) {
  result[name] = [...probe(name, fn)].sort()
  console.log(`${name.padEnd(20)} ${result[name].length} 字段: ${result[name].join(', ')}`)
}

console.log('\n--- TS 输出 ---')
console.log('export const SPEC_DEPS: Record<string, readonly (keyof BData)[]> = {')
for (const [name, keys] of Object.entries(result)) {
  console.log(`  ${name}: [${keys.map((k) => `'${k}'`).join(', ')}],`)
}
console.log('}')

// `--write` 直接把结果写回 src/core/spec/deps.ts（保留文件头注释）
if (process.argv.includes('--write')) {
  const path = 'src/core/spec/deps.ts'
  const before = readFileSync(path, 'utf8')
  const head = before.slice(0, before.indexOf('export const SPEC_DEPS'))
  const body = Object.entries(result)
    .map(([name, keys]) => `  ${name}: [${keys.map((k) => `'${k}'`).join(', ')}],`)
    .join('\n')
  writeFileSync(path, `${head}export const SPEC_DEPS: Record<string, readonly (keyof BData)[]> = {\n${body}\n}\n`)
  console.log('\n已写入', path)
}
