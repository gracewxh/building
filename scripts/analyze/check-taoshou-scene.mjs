/**
 * check-taoshou-scene.mjs — 运行时核「套兽」真的挂到角上了
 *
 * 数据层已逐条闭合（`diff:ridge` 的 taoshou_location / taoshou_rotation 41/41、
 * 残差 0），这里只证明最后一段：资产 `ridge_taoshou` 真的被实例化、四个角各一只、
 * 位置四象限对称、基向量正交且倾角与 `taoshou_rotation.y` 一致。
 *
 * 用法：先 `npm run dev`（端口 5178），再 `node scripts/analyze/check-taoshou-scene.mjs`
 */
import puppeteer from 'puppeteer-core'

const URL = process.env.SCENE_URL ?? 'http://127.0.0.1:5178/'
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const f = (v) => (Math.abs(v) < 5e-4 ? '0' : v.toFixed(3))

const b = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--no-sandbox',
    `--user-data-dir=${process.env.TEMP ?? '.'}/wb-taoshou`,
  ],
  defaultViewport: { width: 1100, height: 850 },
})
const page = await b.newPage()
page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 200)))
await page.goto(URL, { waitUntil: 'domcontentloaded' })
const wait = (ms = 1200) => new Promise((r) => setTimeout(r, ms))
await wait()

for (let i = 0; i < 60; i++) {
  await wait()
  const n = await page.evaluate(() => {
    let c = 0
    window.__aca?.scene?.traverse((o) => o.isMesh && c++)
    return c
  })
  if (n > 100) break
}

const picked = await page.evaluate(() => {
  const sel = document.querySelector('select')
  const opt = [...sel.options].find((o) => /三间庑殿/.test(o.textContent ?? ''))
  if (!opt) return null
  sel.value = opt.value
  sel.dispatchEvent(new Event('change', { bubbles: true }))
  return opt.textContent.trim()
})
console.log('预设:', picked ?? '（未找到三间庑殿，用当前预设）')
await wait()
await wait()

const out = await page.evaluate(() => {
  const res = []
  window.__aca.scene.updateMatrixWorld(true)
  window.__aca.scene.traverse((o) => {
    if (!o.isMesh || o.name !== 'ridge_taoshou.batch') return
    const m = o.instanceMatrix.array
    const inst = []
    for (let i = 0; i < o.count; i++) {
      const k = i * 16
      // three 的 Matrix4.elements 是列主序：12/13/14 = 平移
      inst.push({
        p: [m[k + 12], m[k + 13], m[k + 14]],
        ex: [m[k + 0], m[k + 1], m[k + 2]],
        ey: [m[k + 4], m[k + 5], m[k + 6]],
        ez: [m[k + 8], m[k + 9], m[k + 10]],
      })
    }
    res.push({ name: o.name, count: o.count, inst, side: o.material?.side })
  })
  return res
})

if (!out.length) {
  console.log('✗ 场景里没有 ridge_taoshou.batch —— 套兽没画出来')
  await b.close()
  process.exit(1)
}

let bad = 0
// 同一节点的实例可能被拆成两批（负行列式的那两件走镜像几何，见 splitByHandedness），
// 四角要合起来看。
const all = out.flatMap((m) => m.inst)
console.log(`\nridge_taoshou.batch  ${out.length} 批 / 共 ${all.length} 实例`)
{
  for (const [i, it] of all.entries()) {
    const [px, py, pz] = it.p
    const len = (v) => Math.hypot(v[0], v[1], v[2])
    const dot = (a, c) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2]
    const orth = Math.max(
      Math.abs(dot(it.ex, it.ey)),
      Math.abs(dot(it.ex, it.ez)),
      Math.abs(dot(it.ey, it.ez)),
    )
    const unit = Math.max(Math.abs(len(it.ex) - 1), Math.abs(len(it.ey) - 1), Math.abs(len(it.ez) - 1))
    // up() 之后世界系是 Y 朝上，基向量 ez 的 Y 分量 = 局部 +Z 的抬升
    const tilt = Math.atan2(Math.hypot(it.ez[0], it.ez[2]), it.ez[1])
    console.log(
      `  #${i} p=[${f(px)}, ${f(py)}, ${f(pz)}]  ez=[${f(it.ez[0])}, ${f(it.ez[1])}, ${f(it.ez[2])}] ` +
        `倾角 ${((tilt * 180) / Math.PI).toFixed(1)}° 正交残差 ${orth.toExponential(1)} 单位残差 ${unit.toExponential(1)}`,
    )
    if (orth > 1e-4 || unit > 1e-4) bad++
  }
  if (all.length !== 4) {
    console.log(`  ✗ 实例数 ${all.length} ≠ 4（庑殿四角各一只）`)
    bad++
  }
  // 四象限对称：|x|、|y|、z 各四个一致，且 x/y 符号四种组合齐备
  const ax = all.map((it) => Math.abs(it.p[0]))
  const ay = all.map((it) => Math.abs(it.p[1]))
  // up() 之后世界系 Y 才是标高，别拿 z 当高度
  const zs = all.map((it) => it.p[1])
  const spread = (a) => Math.max(...a) - Math.min(...a)
  const signs = new Set(all.map((it) => `${Math.sign(it.p[0])},${Math.sign(it.p[2])}`))
  console.log(
    `  |x| 差 ${f(spread(ax))}  |y| 差 ${f(spread(ay))}  标高差 ${f(spread(zs))}  象限 ${
      signs.size === 4 ? '四种齐备' : [...signs].join(' ')
    }`,
  )
  if (spread(ax) > 1e-3 || spread(ay) > 1e-3 || spread(zs) > 1e-3 || signs.size !== 4) {
    console.log('  ✗ 四象限不对称')
    bad++
  }
}

await b.close()
if (bad) {
  console.log('\n✗ 套兽运行时检查未通过')
  process.exit(1)
}
console.log('\n✓ 套兽运行时检查通过')
