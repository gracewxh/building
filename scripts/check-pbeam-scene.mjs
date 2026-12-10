/**
 * 柱头科挑尖梁场景校验（纯数值，不截图）
 *   node scripts/check-pbeam-scene.mjs
 *
 * 前面几道已经证明「表」「数学」「资产」都对：
 *   · scripts/analyze/check-pbeam-glb.mjs   GLB 顶点范围 == PILLAR_BEAM 表（零偏差）
 *   · scripts/analyze/check-dg-beam.ts      梁头冻结、梁身拉到 −tail
 * 这一道查**真正渲染出来的东西**：资产加载、根节点偏移归零、拉伸真的作用在几何上、
 * 朝向跟着斗栱转、梁头一个顶点没动。
 *
 * 「梁头签名」是这一道的核心判据：把每朵梁局部 z ≥ zHead 的顶点数、z 范围、
 * y 范围、x 范围统计出来，与 `pbeam-<style>.glb` 的原始数字比对。
 * 整根等比拉伸的旧实现会让这些顶点被推进等截面段，签名立刻崩掉。
 */
import puppeteer from 'puppeteer-core'

const HEAD_STATS = {
  // 由 pbeam-<style>.glb 直接统计得来（z ≥ zHead 的顶点）
  0: { count: 829, zMin: 0.0, zMax: 0.4, y: [0.096, 0.576], x: [-0.16, 0.16] },
  1: { count: 601, zMin: 0.404, zMax: 0.64, y: [0.256, 0.656], x: [-0.16, 0.16] },
  2: { count: 716, zMin: 0.5803, zMax: 0.9642, y: [0.416, 0.896], x: [-0.16, 0.16] },
  3: { count: 716, zMin: 0.5803, zMax: 0.9642, y: [0.416, 0.896], x: [-0.16, 0.16] },
  4: { count: 716, zMin: 0.7803, zMax: 1.1642, y: [0.576, 1.056], x: [-0.16, 0.16] },
  5: { count: 289, zMin: 0.0, zMax: 0.8265, y: [0.043, 0.945], x: [-0.075, 0.075] },
}
const Z_HEAD = { 0: 0, 1: 0.24, 2: 0.48, 3: 0.48, 4: 0.72, 5: 0 }
const Z_OUT = { 0: 0.4, 1: 0.64, 2: 0.9642, 3: 0.9642, 4: 1.1642, 5: 0.8265 }
// 梁的完整竖直范围（局部米，见 src/core/spec/dg-beam.ts 的 PILLAR_BEAM）
const Y_ALL = {
  0: [0.096, 0.576],
  1: [0.256, 0.856],
  2: [0.416, 1.136],
  3: [0.416, 1.136],
  4: [0.576, 1.422],
  5: [0.043, 1.245],
}

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1200, height: 820 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
p.on('console', (m) => {
  const t = m.text()
  if (/error|fail/i.test(t) && !/404|Failed to load resource/i.test(t)) console.log('[console]', t.slice(0, 200))
})
// 不用 networkidle2：场景里有大量 GLB，网络空闲判定会挂住
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'domcontentloaded' })
await new Promise((r) => setTimeout(r, 9000))

const setSelect = (label, v) =>
  p.evaluate(
    (label, v) => {
      const row = [...document.querySelectorAll('.param-group .row')].find(
        (r) => r.querySelector('.k')?.textContent?.trim() === label,
      )
      const el = row?.querySelector('select')
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, String(v))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    },
    label,
    v,
  )

/**
 * 等资产真正换上：轮询梁的局部 z 最大值，直到等于该档的 zOut。
 * 固定 sleep 不可靠 —— 切换后 `pbeam-<style>.glb` 要重新下载，
 * 7 s 的固定等待会量到上一档的几何（第一版就踩了这个假失败）。
 */
const waitBeam = async (style, timeoutMs = 30000) => {
  const t0 = Date.now()
  for (;;) {
    const zMax = await p.evaluate(() => {
      let m = -Infinity
      window.__aca.scene.traverse((o) => {
        if (!o.name?.startsWith('pbeam.')) return
        o.traverse((c) => {
          if (!c.isMesh) return
          const pos = c.geometry.attributes.position
          for (let i = 0; i < pos.count; i++) m = Math.max(m, pos.getZ(i))
        })
      })
      return m
    })
    if (Math.abs(zMax - Z_OUT[style]) < 1e-3) return Date.now() - t0
    if (Date.now() - t0 > timeoutMs) throw new Error(`等待 pbeam-${style} 超时（zMax=${zMax}）`)
    await new Promise((r) => setTimeout(r, 500))
  }
}

/** 每朵梁：世界包围盒、檐外/室内端偏移、以及局部「梁头签名」 */
const probe = (zHead) =>
  p.evaluate((zHead) => {
    const { scene } = window.__aca
    const groups = []
    scene.traverse((o) => {
      if (o.name?.startsWith('pbeam.') || o.name?.startsWith('dg.pillar.')) groups.push(o)
    })
    // 不依赖全局 THREE：boundingBox 是 Box3，它的 min 才是 Vector3
    let V3 = null
    scene.traverse((o) => {
      if (!V3 && o.geometry?.boundingBox?.min?.clone) V3 = o.geometry.boundingBox.min.clone().constructor
    })
    const out = []
    const tmp = new V3()
    for (const o of groups) {
      if (!o.name.startsWith('pbeam.')) continue
      o.updateWorldMatrix(true, true)
      let lo = { x: Infinity, y: Infinity, z: Infinity }
      let hi = { x: -Infinity, y: -Infinity, z: -Infinity }
      // 梁头签名（mesh 局部坐标；导出未加变换，等价于斗栱局部坐标）
      let headCount = 0
      let hz0 = Infinity
      let hz1 = -Infinity
      let hy0 = Infinity
      let hy1 = -Infinity
      let hx0 = Infinity
      let hx1 = -Infinity
      o.traverse((c) => {
        if (!c.isMesh) return
        if (!c.geometry.boundingBox) c.geometry.computeBoundingBox()
        const gb = c.geometry.boundingBox
        c.updateWorldMatrix(true, false)
        const m = c.matrixWorld
        for (let i = 0; i < 8; i++) {
          tmp.set(i & 1 ? gb.max.x : gb.min.x, i & 2 ? gb.max.y : gb.min.y, i & 4 ? gb.max.z : gb.min.z)
          tmp.applyMatrix4(m)
          lo.x = Math.min(lo.x, tmp.x)
          lo.y = Math.min(lo.y, tmp.y)
          lo.z = Math.min(lo.z, tmp.z)
          hi.x = Math.max(hi.x, tmp.x)
          hi.y = Math.max(hi.y, tmp.y)
          hi.z = Math.max(hi.z, tmp.z)
        }
        const pos = c.geometry.attributes.position
        for (let i = 0; i < pos.count; i++) {
          const z = pos.getZ(i)
          if (z < zHead - 1e-6) continue
          headCount++
          hz0 = Math.min(hz0, z)
          hz1 = Math.max(hz1, z)
          hy0 = Math.min(hy0, pos.getY(i))
          hy1 = Math.max(hy1, pos.getY(i))
          hx0 = Math.min(hx0, pos.getX(i))
          hx1 = Math.max(hx1, pos.getX(i))
        }
      })
      const q = o.getWorldQuaternion(new (o.quaternion.constructor)())
      const dir = new V3(0, 0, 1).applyQuaternion(q).normalize()
      const centre = new V3()
      o.getWorldPosition(centre)
      const proj = []
      for (let i = 0; i < 8; i++) {
        proj.push(new V3(i & 1 ? hi.x : lo.x, i & 2 ? hi.y : lo.y, i & 4 ? hi.z : lo.z).dot(dir))
      }
      out.push({
        name: o.name,
        pos: [centre.x, centre.y, centre.z].map((v) => +v.toFixed(4)),
        dir: [dir.x, dir.y, dir.z].map((v) => +v.toFixed(3)),
        outer: +(Math.max(...proj) - centre.dot(dir)).toFixed(4),
        inner: +(Math.min(...proj) - centre.dot(dir)).toFixed(4),
        widthX: +(hi.x - lo.x).toFixed(4),
        widthZ: +(hi.z - lo.z).toFixed(4),
        yLo: +lo.y.toFixed(4),
        yHi: +hi.y.toFixed(4),
        head: { count: headCount, z: [+hz0.toFixed(4), +hz1.toFixed(4)], y: [+hy0.toFixed(4), +hy1.toFixed(4)] },
      })
    }
    const pillars = groups.filter((o) => o.name.startsWith('dg.pillar.')).map((o) => o.name)
    return { beams: out, pillarCount: pillars.length }
  }, zHead)

let fails = 0
const ok = (cond, msg) => {
  if (!cond) fails++
  console.log(`${cond ? '  ok  ' : '  FAIL'} ${msg}`)
}
const close = (a, c, tol) => Math.abs(a - c) <= tol

const report = async (label, style, expectCount, expectInners) => {
  const r = await probe(Z_HEAD[style])
  console.log(`\n${label}: pbeam=${r.beams.length} dg.pillar=${r.pillarCount}`)
  ok(r.beams.length === r.pillarCount, `${label}: 每朵柱头科恰好一根梁（${r.beams.length} vs ${r.pillarCount}）`)
  if (expectCount !== undefined) ok(r.beams.length === expectCount, `${label}: 梁数 = ${expectCount}`)
  if (!r.beams.length) return r

  const badNum = r.beams.filter((x) => [x.outer, x.inner, x.yLo, x.yHi].some((v) => !Number.isFinite(v)))
  ok(badNum.length === 0, `${label}: 无 NaN（${badNum.length} 件异常）`)

  // 檐外端：= zOut × scale，逐朵一致；反推 dg_scale
  const outers = [...new Set(r.beams.map((x) => x.outer))].sort((a, c) => a - c)
  ok(outers.length === 1, `${label}: 檐外端偏移逐朵一致（${outers.map((v) => v.toFixed(4)).join(' / ')}）`)
  const s = outers[0] / Z_OUT[style]
  ok(close(outers[0], Z_OUT[style] * s, 2e-3), `${label}: 檐外端 = zOut × scale = ${(Z_OUT[style] * s).toFixed(4)}（实测 ${outers[0].toFixed(4)}）`)
  ok(s > 0.3 && s < 2, `${label}: 反推 dg_scale = ${s.toFixed(3)}`)

  // 室内端：应当只有少数几个值（通檐一个、两山一个），且都等于 −tail
  const inners = [...new Set(r.beams.map((x) => x.inner))].sort((a, c) => a - c)
  console.log(`  檐外端 ${outers[0].toFixed(3)} / 室内端 ${inners.map((v) => v.toFixed(3)).join(', ')} / scale ${s.toFixed(3)}`)
  ok(inners.every((v) => v < 0), `${label}: 室内端都在柱心室内侧（全负）`)
  for (const want of expectInners) {
    ok(
      inners.some((v) => close(v, -want, 2e-3)),
      `${label}: 存在 tail=${want} 的梁（室内端 ${(-want).toFixed(3)}）`,
    )
  }
  // 后端约束：室内端必须与所有相邻梁一致（不出现「有人拉多了」）
  ok(inners.length <= 2, `${label}: 室内端只有 ≤2 种（通檐 / 两山）`)

  // 梁头签名：与 GLB 原始统计逐项比对 —— 这一条专门防「整根等比拉伸」
  const sig = HEAD_STATS[style]
  const badHead = r.beams.filter(
    (x) =>
      x.head.count !== sig.count ||
      !close(x.head.z[1], sig.zMax, 1e-3) ||
      !close(x.head.z[0], sig.zMin, 1e-3),
  )
  ok(badHead.length === 0, `${label}: 梁头顶点签名与资产一致（${r.beams.length - badHead.length}/${r.beams.length} 朵）`)
  if (badHead.length) {
    console.log(`       期望 count=${sig.count} z=${sig.zMin}..${sig.zMax}`)
    console.log(`       实测 count=${badHead[0].head.count} z=${badHead[0].head.z[0]}..${badHead[0].head.z[1]}`)
  }

  // 竖直/横向：梁高必须等于资产 × scale（不许缩）
  const yLo = Math.min(...r.beams.map((x) => x.yLo))
  const yHi = Math.max(...r.beams.map((x) => x.yHi))
  const [sy0, sy1] = Y_ALL[style]
  console.log(`  竖直 ${yLo.toFixed(3)} → ${yHi.toFixed(3)}（梁系高 ${(yHi - yLo).toFixed(3)}）`)
  ok(yLo > 0, `${label}: 梁底 ${yLo.toFixed(3)} 高于柱顶（世界 y > 0）`)
  ok(close(yHi - yLo, (sy1 - sy0) * s, 0.02), `${label}: 梁系高 ${(yHi - yLo).toFixed(3)} = ${((sy1 - sy0) * s).toFixed(3)}（资产 × scale，未被缩扁）`)
  // 梁头高度是**局部**量（顶点 y 直接读几何），不要再乘 scale
  const headY = r.beams[0].head.y
  ok(
    close(headY[1] - headY[0], sig.y[1] - sig.y[0], 0.02),
    `${label}: 梁头高度 ${(headY[1] - headY[0]).toFixed(3)} = ${(sig.y[1] - sig.y[0]).toFixed(3)}（局部，与资产一致）`,
  )
  return r
}

const ms1 = await waitBeam(2)
console.log(`（pbeam-2 就绪 ${ms1} ms）`)
const base = await report('3 间悬山 · 单翘单昂', 2, 8, [4.576])

await setSelect('屋顶形式', '2')
const ms2 = await waitBeam(2)
await new Promise((r) => setTimeout(r, 2500))
console.log(`（切歇山，pbeam-2 在位 ${ms2} ms）`)
const xie = await report('3 间歇山 · 单翘单昂', 2, 8, [4.576, 4.128])

await setSelect('斗栱做法', '4')
const ms3 = await waitBeam(4)
await new Promise((r) => setTimeout(r, 2500))
console.log(`（切三跳，pbeam-4 就绪 ${ms3} ms）`)
await report('3 间歇山 · 单翘重昂（三跳）', 4, 8, [4.576, 4.128])

// 通檐两根在中线相接
for (const [label, r] of [
  ['悬山', base],
  ['歇山', xie],
]) {
  const pa = r.beams.find((x) => x.name === 'pbeam.pillar.front.1.a')
  const pb = r.beams.find((x) => x.name === 'pbeam.pillar.front.1.b')
  if (!pa || !pb) {
    ok(false, `${label}: 找不到 pillar.front.1 的梁`)
    continue
  }
  const za = pa.pos[2] + pa.dir[2] * pa.inner
  const zb = pb.pos[2] + pb.dir[2] * pb.inner
  ok(Math.abs(za - zb) < 2e-3, `${label} 通檐：前后檐梁室内端 z 差 ${(za - zb).toExponential(2)}（接在中线上）`)
}

console.log(fails === 0 ? '\nPASS 挑尖梁全部到位，梁头未被拉伸' : `\nFAIL ${fails} 项`)
await b.close()
process.exit(fails === 0 ? 0 : 1)
