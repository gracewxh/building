/**
 * 逐实例法线朝向审计：把几何法线乘实例矩阵的法线矩阵，
 * 统计每个批次里「世界法线朝下」的实例数（朝下 = 内外翻转）。
 *
 *   node scripts/analyze/probe-normal-sign.mjs [屋顶形式]
 */
import puppeteer from 'puppeteer-core'

const roof = process.argv[2] ?? '歇山'
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox', `--user-data-dir=${process.env.TEMP}/wb-shot-bf`],
  defaultViewport: { width: 800, height: 600 },
})
const page = await b.newPage()
await page.goto('http://127.0.0.1:5188/', { waitUntil: 'domcontentloaded' })
const wait = (ms = 1000) => new Promise((r) => setTimeout(r, ms))
await wait(1500)
for (let i = 0; i < 60; i++) {
  await wait(500)
  const n = await page.evaluate(() => { let c = 0; window.__aca?.scene?.traverse((o) => o.isMesh && c++); return c })
  if (n > 100) break
}
await page.evaluate(() => {
  const s = document.querySelector('select')
  const o = [...s.options].find((o) => (o.textContent ?? '').includes('单体建筑'))
  s.value = o.value
  s.dispatchEvent(new Event('change', { bubbles: true }))
})
await wait(1200)
await page.evaluate((r) => {
  const ss = [...document.querySelectorAll('select')]
  const t = ss.find((s) => [...s.options].some((o) => o.textContent?.trim() === '悬山'))
  const o = [...t.options].find((o) => o.textContent?.trim() === r)
  t.value = o.value
  t.dispatchEvent(new Event('change', { bubbles: true }))
}, roof)
await wait(2500)

const res = await page.evaluate(() => {
  const sc = window.__aca.scene
  sc.updateMatrixWorld(true)
  const out = []
  sc.traverse((o) => {
    if (!o.isMesh || !o.isInstancedMesh) return
    if (!/^(tile|ridge)/.test(o.name)) return
    const nr = o.geometry.getAttribute('normal')
    if (!nr) return
    const m = new o.matrixWorld.constructor()
    const nm = new o.matrixWorld.constructor()
    let down = 0
    let up = 0
    const samples = []
    const stride = Math.max(1, Math.floor(nr.count / 8))
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m)
      m.premultiply(o.matrixWorld)
      nm.copy(m).invert().transpose()
      let s = 0
      let c = 0
      for (let k = 0; k < nr.count; k += stride) {
        const v = { x: nr.getX(k), y: nr.getY(k), z: nr.getZ(k) }
        const e = nm.elements
        const x = e[0] * v.x + e[4] * v.y + e[8] * v.z
        const y = e[1] * v.x + e[5] * v.y + e[9] * v.z
        const z = e[2] * v.x + e[6] * v.y + e[10] * v.z
        const l = Math.hypot(x, y, z) || 1
        s += y / l
        c++
      }
      const avg = s / c
      if (avg < -0.15) down++
      else if (avg > 0.15) up++
      if (samples.length < 2 && Math.abs(avg) < 2) samples.push(+avg.toFixed(3))
    }
    out.push({ name: o.name, count: o.count, down, up, samples })
  })
  return out
})
for (const r of res) console.log(JSON.stringify(r))
await b.close()
