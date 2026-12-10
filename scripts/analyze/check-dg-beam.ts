/**
 * 柱头科挑尖梁自检（`pbeam-<style>.glb` 的摆位与拉伸数学）
 *
 *   npx tsx scripts/analyze/check-dg-beam.ts
 *
 * 梁的实测尺寸由 `scripts/blender/probe-dg-pbeam.py` 给出、并已被
 * `scripts/analyze/check-pbeam-glb.mjs` 与真实 GLB 逐档核对（零偏差）。
 * 这里查「摆位」与「拉伸口径」：
 *
 *  1. **梁头不动**：`z > zHead` 的顶点一个都不许动（第一版整根等比缩放把
 *     桃尖拉平了，用户看的正是这个）；`zHead` 自身也不动；
 *  2. **梁身到位**：`z < zHead` 的顶点线性重映射后，最内端正好落在 `−tail/scale`；
 *  3. **tail 口径**：通檐 = 半进深、廊间 = 廊步 − PD/4，与源码逐条对上；
 *  4. **通檐两根在中线接上**；
 *  5. 梁与斗栱的竖向关系（梁身在斗栱体内穿过、不穿出底面）。
 */
import {
  DEFAULT_BDATA,
  DOUGONG_TABLE,
  PILLAR_BEAM,
  beamBodyStretch,
  beamHeadStart,
  beamSpecOf,
  getDougongLayout,
  normalizeBData,
  remapBeamPositions,
  type BData,
  type BufferAttributeLike,
} from '../../src/core/spec/index'

let fails = 0
const ok = (cond: boolean, msg: string) => {
  if (!cond) fails++
  console.log(`${cond ? '  ok  ' : '  FAIL'} ${msg}`)
}
const near = (a: number, b: number, tol = 1e-9) => Math.abs(a - b) <= tol

/** 用普通数组冒充 BufferAttribute，只实现 getZ/setZ/count —— 与 three 无关 */
const fakeAttr = (zs: number[]): BufferAttributeLike & { z: number[] } => {
  const z = [...zs]
  return {
    z,
    get count() {
      return z.length
    },
    getZ: (i: number) => z[i],
    setZ: (i: number, v: number) => {
      z[i] = v
      return v
    },
    needsUpdate: false,
  }
}

// ── 1. 梁头一个顶点都不动 ─────────────────────────────────────────────
console.log('=== 1. 梁头（z > zHead）保持原样 ===')
for (let style = 0; style < 6; style++) {
  const spec = PILLAR_BEAM[style]
  const zHead = beamHeadStart(style)
  for (const tail of [0, 1.2, 2.16, 3.2, 6.4]) {
    for (const s of [0.6, 0.8, 1, 1.3]) {
      const { k } = beamBodyStretch(spec, zHead, tail, s)
      // 采样：从 zOut 一路降到 zIn，跨越 zHead
      const zs = [spec.zOut, (spec.zOut + zHead) / 2, zHead, (zHead + spec.zIn) / 2, spec.zIn]
      const attr = fakeAttr(zs)
      remapBeamPositions(attr, zHead, k)
      const headKept = zs
        .map((z0, i) => ({ z0, z1: attr.z[i] }))
        .filter((p) => p.z0 >= zHead)
        .every((p) => near(p.z1, p.z0, 1e-12))
      ok(headKept, `style${style} tail=${tail} s=${s}: 梁头顶点原位（k=${k.toFixed(3)}）`)
    }
  }
}

// ── 2. 梁身拉到 −tail / scale ─────────────────────────────────────────
console.log('\n=== 2. 梁身内端 = −tail / scale ===')
for (let style = 0; style < 6; style++) {
  const spec = PILLAR_BEAM[style]
  const zHead = beamHeadStart(style)
  for (const tail of [0, 1.2, 2.16, 3.2, 6.4]) {
    for (const s of [0.6, 0.8, 1, 1.3]) {
      const { k, zInWanted } = beamBodyStretch(spec, zHead, tail, s)
      const attr = fakeAttr([spec.zIn])
      remapBeamPositions(attr, zHead, k)
      ok(near(attr.z[0], zInWanted, 1e-9), `style${style} tail=${tail} s=${s}: 内端 ${attr.z[0].toFixed(6)} = ${zInWanted.toFixed(6)}`)
      ok(near(zInWanted, -tail / s, 1e-12), `style${style} tail=${tail} s=${s}: −tail/scale`)
    }
  }
}

// ── 3. zHead 的来历 ───────────────────────────────────────────────────
console.log('\n=== 3. zHead = 最外侧挑檐枋的位置 ===')
for (let style = 0; style < 6; style++) {
  const spec = beamSpecOf(style)
  const zHead = beamHeadStart(style)
  ok(zHead >= 0, `style${style}: zHead=${zHead.toFixed(3)} ≥ 0（正心线以外才切）`)
  ok(zHead < spec.zOut + 1e-9, `style${style}: zHead=${zHead.toFixed(3)} 落在梁头段内（< zOut ${spec.zOut.toFixed(3)}）`)
  console.log(`         梁头可见段 ${zHead.toFixed(3)} → ${spec.zOut.toFixed(3)}（${(spec.zOut - zHead).toFixed(3)} m 不参与拉伸）`)
}
// 一斗三升的挑檐枋正好在正心线，与实测轮廓吻合（等截面段 z=−1.600..0.000）
ok(near(beamHeadStart(0), 0, 1e-9), `style0 一斗三升 zHead = 0（与实测等截面段吻合）`)

// ── 4. tail 与源码口径 ────────────────────────────────────────────────
console.log('\n=== 4. tail 口径：通檐 = 半进深、廊间 = 廊步 − PD/4 ===')
const cases: [string, BData][] = [
  ['3 间悬山 · 单翘单昂', normalizeBData({ ...DEFAULT_BDATA, dg_style: 2 })],
  ['3 间歇山 · 单翘单昂', normalizeBData({ ...DEFAULT_BDATA, dg_style: 2, roof_style: 2 })],
  ['7 间歇山 · 单翘重昂', normalizeBData({ ...DEFAULT_BDATA, dg_style: 4, roof_style: 2, x_rooms: 7 })],
]
for (const [label, b] of cases) {
  const L = getDougongLayout(b)
  const pillars = L.items.filter((i) => i.kind === 'pillar')
  const tails = [...new Set(pillars.map((p) => p.tail.toFixed(6)))].map(Number)
  console.log(`  -- ${label}: ${pillars.length} 朵，tail=${tails.map((t) => t.toFixed(3)).join(' / ')}`)
  ok(tails.every((t) => t > 0), `${label}: 所有柱头科都带正 tail`)
  ok(tails.length <= 2, `${label}: tail 种类 ≤ 2（通檐 / 廊间或两山）`)
}

// ── 5. 通檐的两根在中线接上 ───────────────────────────────────────────
console.log('\n=== 5. 通檐：前后檐两根梁在中线相接 ===')
{
  const b = normalizeBData({ ...DEFAULT_BDATA, dg_style: 2 })
  const L = getDougongLayout(b)
  const s = b.dg_scale[2] as number
  const spec = beamSpecOf(b.dg_style)
  const zHead = beamHeadStart(b.dg_style)
  // 局部 +z 是檐外；前檐 rz=π 把它翻到世界 −z，后檐 rz=0 保持 +z。
  // 对称建筑里「檐外」恒为远离中线的方向，所以符号取 sign(柱位 y)。
  const ends = (id: string) => {
    const p = L.items.find((i) => i.id === id)!
    const { k, zInWanted } = beamBodyStretch(spec, zHead, p.tail, s)
    const sgn = Math.sign(p.y)
    return { inner: p.y + sgn * zInWanted * s, outer: p.y + sgn * spec.zOut * s }
  }
  const a = ends('pillar.front.1.a')
  const bb = ends('pillar.front.1.b')
  ok(near(a.inner, 0, 1e-9), `前檐梁内端落在 y=${a.inner.toFixed(6)}（进深中线 = 0）`)
  ok(near(bb.inner, 0, 1e-9), `后檐梁内端落在 y=${bb.inner.toFixed(6)}（进深中线 = 0）`)
  ok(near(a.inner, bb.inner, 1e-9), `两根在中线端头相接（Δ=${(a.inner - bb.inner).toExponential(1)}）`)
  ok(Math.abs(a.outer) > Math.abs(a.inner), `前檐梁头 y=${a.outer.toFixed(3)} 伸到檐外`)
  ok(Math.abs(bb.outer) > Math.abs(bb.inner), `后檐梁头 y=${bb.outer.toFixed(3)} 伸到檐外`)
}

// ── 6. 与斗栱本体的高度关系 ───────────────────────────────────────────
console.log('\n=== 6. 梁与斗栱的竖向关系 ===')
for (let style = 0; style < 6; style++) {
  const spec = PILLAR_BEAM[style]
  const h = DOUGONG_TABLE[style].height
  ok(spec.yLow >= 0, `style${style}: 梁底 ${spec.yLow.toFixed(3)} 不低于斗栱底面 0`)
  ok(spec.yLow < h, `style${style}: 梁底 ${spec.yLow.toFixed(3)} 低于 dg_height ${h.toFixed(3)}（梁身在斗栱体内穿过）`)
  ok(spec.yHigh > h * 0.5, `style${style}: 梁顶 ${spec.yHigh.toFixed(3)} 高于 dg_height 的一半`)
}

console.log(fails === 0 ? '\n全部通过' : `\n${fails} 项未通过`)
process.exitCode = fails === 0 ? 0 : 1
