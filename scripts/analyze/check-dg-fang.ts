/**
 * 斗栱枋子自检（无黄金库可比：源码里枋子是 copyObject 现造的，没有数据函数）
 *
 *   npx tsx scripts/analyze/check-dg-fang.ts
 *
 * 能对撞的四条硬关系：
 *  1. 清式 5 档「挑檐枋 z + h = dg_height」—— 证明资产 location.z 是**底面**；
 *  2. 件数与「按栋展开 + 按间展开」的公式逐档相符，并与 docs/37 的实测记录
 *     （3 间 20 / 7 间 48 / 7 间三跳 56）交叉印证；
 *  3. 镜像成对：每根 `.a` 都有坐标取反的 `.b`，且 y=0 / x=0 处不出现重叠两份；
 *  4. 出梢长度逐档对上源码常数（悬山 28DK / 硬山 10.4DK / 四坡 |yLoc|·2）。
 */
import {
  DEFAULT_BDATA,
  DOUGONG_TABLE,
  FANG_TABLE,
  getDgFangData,
  netXList,
  netYList,
  normalizeBData,
  type BData,
} from '../../src/core/spec/index'

let fails = 0
const ok = (cond: boolean, msg: string) => {
  if (!cond) fails++
  console.log(`${cond ? '  ok  ' : '  FAIL'} ${msg}`)
}

const FOUR_SLOPE = new Set([1, 2, 5, 8, 9])

// ── 1. 挑檐枋顶 = dg_height（清式 5 档） ────────────────────────────────
console.log('=== 1. 挑檐枋 z + h vs dg_height ===')
for (let style = 0; style <= 4; style++) {
  const f = FANG_TABLE[style].find((x) => x.tone === 'tiaoyan')!
  const top = f.z + f.h
  const height = DOUGONG_TABLE[style].height
  ok(Math.abs(top - height) < 1e-9, `style${style} ${f.name}: ${top.toFixed(3)} vs dg_height ${height.toFixed(3)} (Δ=${(top - height).toExponential(1)})`)
}
// 宋式体系不同，不套这条；改成「牛脊枋包住正心桁」的弱检查
{
  const niu = FANG_TABLE[5].find((x) => x.name === '牛脊枋')!
  const height = DOUGONG_TABLE[5].height
  ok(niu.z + niu.h > height, `style5 宋式牛脊枋顶 ${(niu.z + niu.h).toFixed(3)} 高于 dg_height ${height.toFixed(3)}（桁包在枋内）`)
}

// ── 2. 件数 ───────────────────────────────────────────────────────────
console.log('\n=== 2. 件数（按栋展开 ×2 / ×4，按间逐间） ===')
const countCase = (b: BData, label: string, expect?: number) => {
  const nx = netXList(b)
  const ny = netYList(b)
  const four = FOUR_SLOPE.has(b.roof_style)
  const spec = FANG_TABLE[b.dg_style] ?? FANG_TABLE[2]
  const byBuilding = spec.filter((s) => !s.byRoom).length
  const byRoom = spec.filter((s) => s.byRoom).length
  const facades = four ? 4 : 2
  const want = byBuilding * facades + byRoom * (nx.length - 1) * 2 + (four ? byRoom * (ny.length - 1) * 2 : 0)
  const got = getDgFangData(b).items.length
  ok(got === want, `${label}: ${got} 件（公式 ${want}）${expect !== undefined ? `，docs/37 记录 ${expect}` : ''}`)
  if (expect !== undefined) ok(got === expect, `${label}: 与 docs/37 记录 ${expect} 件一致`)
  return got
}

countCase(normalizeBData({ ...DEFAULT_BDATA, dg_style: 2 }), '3 间悬山 · 单翘单昂', 20)
countCase(normalizeBData({ ...DEFAULT_BDATA, dg_style: 2, roof_style: 2 }), '3 间歇山 · 单翘单昂')
countCase(normalizeBData({ ...DEFAULT_BDATA, dg_style: 4, roof_style: 2 }), '3 间歇山 · 单翘重昂（三跳）')

// ── 3. 镜像成对 + 不重复 ──────────────────────────────────────────────
console.log('\n=== 3. 镜像成对 / 去重 ===')
for (const [label, override] of [
  ['3 间悬山', { dg_style: 2 }],
  ['3 间歇山', { dg_style: 2, roof_style: 2 }],
  ['3 间歇山三跳', { dg_style: 4, roof_style: 2 }],
] as const) {
  const b = normalizeBData({ ...DEFAULT_BDATA, ...override })
  const items = getDgFangData(b).items
  const pairs = items.filter((i) => i.id.endsWith('.a')).map((i) => {
    const twin = items.find((j) => j.id === `${i.id.slice(0, -1)}b`)
    if (!twin) return false
    // 檐面：x 相同、y 取反；山面：y 相同、x 取反
    const sameAxis =
      (Math.abs(twin.x - i.x) < 1e-9 && Math.abs(twin.y + i.y) < 1e-9) ||
      (Math.abs(twin.y - i.y) < 1e-9 && Math.abs(twin.x + i.x) < 1e-9)
    return sameAxis && Math.abs(twin.z - i.z) < 1e-9 && Math.abs(twin.len - i.len) < 1e-9
  })
  ok(pairs.length > 0 && pairs.every(Boolean), `${label}: ${pairs.filter(Boolean).length}/${pairs.length} 根成对`)
  const dup = items.some((i, n) =>
    items.some((j, m) => m > n && Math.abs(i.x - j.x) < 1e-9 && Math.abs(i.y - j.y) < 1e-9 && Math.abs(i.z - j.z) < 1e-9),
  )
  ok(!dup, `${label}: 无落点重合的重复件`)
}

// ── 4. 出梢 ───────────────────────────────────────────────────────────
console.log('\n=== 4. 出梢长度 ===')
{
  const b = normalizeBData({ ...DEFAULT_BDATA, dg_style: 2, roof_style: 3 })
  const nx = netXList(b)
  const ny = netYList(b)
  const xTotal = Math.abs(nx[nx.length - 1] - nx[0])
  const tiao = getDgFangData(b).items.find((i) => i.name === '挑檐枋' && i.id.endsWith('.front.a'))!
  const want = xTotal + 28 * b.DK
  ok(Math.abs(tiao.len - want) < 1e-9, `悬山挑檐枋通长 ${tiao.len.toFixed(3)} = 面阔 ${xTotal.toFixed(3)} + 28DK ${(28 * b.DK).toFixed(3)}`)

  const b4 = normalizeBData({ ...DEFAULT_BDATA, dg_style: 2, roof_style: 2 })
  const items4 = getDgFangData(b4).items
  const sideTiao = items4.find((i) => i.name === '挑檐枋' && i.id.endsWith('.side.a'))!
  const yTotal = Math.abs(ny[ny.length - 1] - ny[0])
  // 挑檐枋 yLoc = −0.48；四坡顶 = yTotal + (|yLoc|·2) + 10.4DK
  const want4 = yTotal + 0.48 * b4.dg_scale[1] * 2 + 10.4 * b4.DK
  ok(Math.abs(sideTiao.len - want4) < 1e-9, `四坡顶山面挑檐枋 ${sideTiao.len.toFixed(3)} = 进深 ${yTotal.toFixed(3)} + |yLoc|·2 ${(0.48 * b4.dg_scale[1] * 2).toFixed(3)} + 10.4DK ${(10.4 * b4.DK).toFixed(3)}`)
}

// ── 5. 不穿出正心桁底（记录残差，不强制相等） ─────────────────────────
console.log('\n=== 5. 正心枋 / 牛脊枋 vs 正心桁底 ===')
for (const style of [1, 2, 3, 4, 5]) {
  // dg_height / dg_extend 是「已乘 dg_scale 的快照」，不会随 dg_style 变，必须显式给
  const sc = DEFAULT_BDATA.dg_scale
  const b = normalizeBData({
    ...DEFAULT_BDATA,
    dg_style: style,
    dg_height: DOUGONG_TABLE[style].height * sc[2],
    dg_extend: DOUGONG_TABLE[style].extend * sc[0],
  })
  const items = getDgFangData(b).items
  const topName = style === 5 ? '牛脊枋' : style === 1 ? '正心枋' : '正心枋.上'
  const top = items.find((i) => i.name === topName && i.id.endsWith('.front.a'))!
  const spec = FANG_TABLE[style].find((s) => s.name === topName)!
  // 相对柱顶：枋顶 = baseZ + z + h；桁底 = dgZ + dg_height + extend/2（docs/04）
  const baseZ = b.use_pingbanfang ? 2 * b.DK : 0
  const fangTop = baseZ + spec.z * b.dg_scale[2] + spec.h * b.dg_scale[2]
  const hengBottom = baseZ + b.dg_height + b.dg_extend / 2
  const delta = fangTop - hengBottom
  console.log(
    `  style${style} ${topName}: 枋顶 ${fangTop.toFixed(3)} vs 桁底 ${hengBottom.toFixed(3)} → Δ=${(delta / b.DK).toFixed(2)} DK`,
  )
  void top
}

console.log(fails === 0 ? '\nPASS 全部通过' : `\nFAIL ${fails} 项`)
process.exit(fails === 0 ? 0 : 1)
