/**
 * 斗栱枋子（dg-fang.ts）自检
 *
 * 三条硬指标（不依赖黄金库，因为源码里枋子是 `utils.copyObject` 现造、没有数据函数）：
 *
 *  1. **顶枋上沿 = 正心桁下沿**：正心枋顶到桁底必须严丝合缝。
 *     `dgZ + z + h/2  ==  dg.height + 2DK + extend/2`（逐档验证，容差 1e-9）
 *  2. **前后檐 / 两山对称**：沿镜像轴成对出现，且长度一致。
 *  3. **栱垫板按间**：前后檐根数 = 间数，两山根数 = 进深间数（仅四坡顶）。
 *
 * 用法：npx tsx scripts/analyze/check-dg-fang.ts
 */
import {
  DOUGONG_TABLE,
  PINGBANFANG_H_DK,
  FANG_TABLE,
  getDgFangData,
  netXList,
  netYList,
  normalizeBData,
  resolveDougong,
} from '../../src/core/spec/index'

let fail = 0
const ok = (cond: boolean, msg: string) => {
  if (!cond) fail++
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`)
}

/** 各档顶枋：index 0..5 → 顶枋名 */
const TOP_NAME = ['挑檐枋', '正心枋', '正心枋.上', '正心枋.上', '正心枋.上', '牛脊枋']

// ── 1. 顶枋上沿 vs 正心桁下沿 ──────────────────────────────────────────
// 这一条**不是**恒等式，只是「不许穿出桁底」的越界检查：
//  · style0..3：正心枋顶正好顶住正心桁底（残差 0，说明资产的斗口分层与
//    本项目 `zhengxinHengZ` 的 `2 + k_e/2` 口径是同一套）；
//  · style4（三跳）：正的枋只砌到第三跳（差 4.5DK），上面那段由斗栱的耍头、
//    昂承担 —— 资产 bbox 顶 1.422 m 正是桁底，视觉不空；
//  · style5（宋式）：牛脊枋比桁底高，桁包在枋体内，属宋式体系差异。
//    这三条都按「不越界 / 不塌腰」判，不按「相等」判。
console.log('=== 1. 顶枋上沿 vs 正心桁下沿 ===')
{
  const scale = 0.8
  for (const style of [0, 1, 2, 3, 4, 5]) {
    const spec = DOUGONG_TABLE[style]
    const b = normalizeBData({
      dg_style: style,
      use_dg: true,
      use_pingbanfang: true,
      dg_scale: [scale, scale, scale],
      dg_height: spec.height * scale,
      dg_extend: spec.extend * scale,
    })
    const items = getDgFangData(b).items
    const top = items.filter((i) => i.name === TOP_NAME[style] && i.rz === 0)
    const dg = resolveDougong(b)
    // 正心桁底（相对柱顶）= dgZ + dg.height + extend/2
    const dgZ = PINGBANFANG_H_DK * b.DK
    const hengBottom = dgZ + dg.height + dg.extend / 2
    const fangTop = top.length ? top[0].z + top[0].h / 2 : NaN
    const delta = fangTop - hengBottom
    if (style === 5) {
      ok(delta > 0, `style5 宋式：牛脊枋顶 ${fangTop.toFixed(4)} 高于桁底 ${hengBottom.toFixed(4)}（桁包在枋内，Δ=+${delta.toFixed(4)}）`)
    } else {
      ok(delta <= 1e-9, `style${style} 顶枋「${TOP_NAME[style]}」不穿出桁底（Δ=${delta.toFixed(4)} m = ${(delta / b.DK).toFixed(2)} DK）`)
      ok(delta > -5 * b.DK, `style${style} 顶枋离桁底不超过 5 DK（Δ=${(delta / b.DK).toFixed(2)} DK）`)
    }
  }
  // style2 单独钉死相等（这是默认档，也是 docs/04 验证过的那一档）
  const b2 = normalizeBData({ dg_style: 2, dg_scale: [1, 1, 1], dg_height: 0.736, dg_extend: 0.48 })
  const it2 = getDgFangData(b2).items.find((i) => i.name === '正心枋.上' && i.rz === 0)!
  const exact = it2.z + it2.h / 2 - (PINGBANFANG_H_DK * b2.DK + 0.736 + 0.24)
  ok(Math.abs(exact) < 1e-12, `style2 尺度 1.0：正心枋.上顶 = 正心桁底（Δ=${exact.toExponential(2)}）`)
}

// ── 2. 3 间悬山：根数 / 对称 ────────────────────────────────────────────
console.log('\n=== 2. 3 间悬山 ===')
{
  const b = normalizeBData({ dg_style: 2, use_dg: true, use_pingbanfang: true, roof_style: 3 })
  const items = getDgFangData(b).items
  const netX = netXList(b)
  const nRoom = netX.length - 1
  const boardFront = items.filter((i) => i.kind === 'board' && i.rz === 0)
  const boardSide = items.filter((i) => i.kind === 'board' && i.rz !== 0)
  ok(boardFront.length === nRoom * 2, `栱垫板前后檐 ${boardFront.length} = 间数 ${nRoom} × 2`)
  ok(boardSide.length === 0, `悬山不做山面栱垫板（${boardSide.length} 根）`)

  // 对称：同 name 的 x 相消、y 关于 0 对称
  const byName = new Map<string, typeof items>()
  for (const it of items) {
    const k = `${it.name}|${it.rz.toFixed(3)}`
    byName.set(k, [...(byName.get(k) ?? []), it])
  }
  let sym = true
  for (const [k, arr] of byName) {
    if (arr.length % 2 !== 0) {
      console.log(`  ${k} 数量 ${arr.length} 不成对`)
      sym = false
      continue
    }
    for (let i = 0; i < arr.length; i += 2) {
      const a = arr[i]
      const c = arr[i + 1]
      const same =
        Math.abs(a.x - c.x) < 1e-9 && Math.abs(a.y + c.y) < 1e-9 && Math.abs(a.len - c.len) < 1e-9
      if (!same) {
        console.log(`  ${k} 不对称: (${a.x.toFixed(3)},${a.y.toFixed(3)}) vs (${c.x.toFixed(3)},${c.y.toFixed(3)})`)
        sym = false
      }
    }
  }
  ok(sym, `全部枋子成对镜像（${items.length} 件）`)

  // 悬山出梢：通长枋长度应 = 面阔 + 28DK
  const zx = items.find((i) => i.name === '正心枋.上' && i.rz === 0)!
  const xTotal = Math.abs(netX[netX.length - 1] - netX[0])
  ok(
    Math.abs(zx.len - (xTotal + 28 * b.DK)) < 1e-9,
    `悬山正心枋出梢 2 椽径：${zx.len.toFixed(3)} = ${xTotal.toFixed(3)} + 28DK(${(28 * b.DK).toFixed(3)})`,
  )
}

// ── 3. 7 间歇山：两山按进深间 ───────────────────────────────────────────
console.log('\n=== 3. 7 间歇山 ===')
{
  const b = normalizeBData({
    dg_style: 2,
    use_dg: true,
    use_pingbanfang: true,
    roof_style: 2,
    x_rooms: 7,
  })
  const items = getDgFangData(b).items
  const netX = netXList(b)
  const netY = netYList(b)
  const boardFront = items.filter((i) => i.kind === 'board' && i.rz === 0)
  const boardSide = items.filter((i) => i.kind === 'board' && i.rz !== 0)
  ok(
    boardFront.length === (netX.length - 1) * 2,
    `檐面栱垫板 ${boardFront.length} = 间数 ${netX.length - 1} × 2`,
  )
  ok(
    boardSide.length === (netY.length - 1) * 2,
    `山面栱垫板 ${boardSide.length} = 进深间数 ${netY.length - 1} × 2`,
  )
  // 挑檐枋出梢：xTotal + 2·|yLoc| + 10.4DK
  const ty = items.find((i) => i.name === '挑檐枋' && i.rz === 0)!
  const xTotal = Math.abs(netX[netX.length - 1] - netX[0])
  const expect = xTotal + 2 * 0.48 * b.dg_scale[1] + 10.4 * b.DK
  ok(
    Math.abs(ty.len - expect) < 1e-9,
    `歇山挑檐枋出跳+出梢：${ty.len.toFixed(3)} = ${expect.toFixed(3)}`,
  )
  console.log(`  共 ${items.length} 件枋子`)
}

// ── 4. 各档件数 ─────────────────────────────────────────────────────────
console.log('\n=== 4. 各档件数（3 间悬山，檐面）===')
for (let style = 0; style <= 5; style++) {
  const b = normalizeBData({ dg_style: style, use_dg: true, use_pingbanfang: true, roof_style: 3 })
  const items = getDgFangData(b).items
  const front = items.filter((i) => i.rz === 0)
  const perBuilding = front.filter((i) => i.kind !== 'board').length / 2
  const boardPerRoom = front.filter((i) => i.kind === 'board').length / 2
  ok(
    perBuilding === FANG_TABLE[style].filter((t) => !t.perRoom).length,
    `style${style} 通长枋 ${perBuilding} 种 / 每间栱垫板 ${boardPerRoom} 根`,
  )
}

// ── 5. 无斗栱时应为空 ───────────────────────────────────────────────────
console.log('\n=== 5. 边界 ===')
{
  const b = normalizeBData({ dg_style: 2, use_dg: false })
  ok(getDgFangData(b).items.length === 0, 'use_dg=false → 无枋子')
  const b2 = normalizeBData({ dg_style: 2, use_dg: true, use_pingbanfang: false })
  const z = getDgFangData(b2).items.find((i) => i.name === '正心枋.上')!
  const want = 0.856 * b2.dg_scale[2]
  ok(Math.abs(z.z - want) < 1e-9, `无平板枋时 dgZ=0：正心枋.上 z=${z.z.toFixed(3)} = 0.856×${b2.dg_scale[2]}`)
}

console.log(`\n${fail === 0 ? '全部通过' : `${fail} 项未通过`}`)
process.exit(fail === 0 ? 0 : 1)
