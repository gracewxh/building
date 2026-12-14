/**
 * 打印 ridge_end（端头盘子）实例矩阵的基（位置 / ex / ey / ez）。
 *
 *   node scripts/analyze/dump-ridge-end.mjs [屋顶形式]
 */
import puppeteer from 'puppeteer-core'

const roof = process.argv[2] ?? '歇山'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--no-sandbox',
    `--user-data-dir=${process.env.TEMP ?? '.'}/wb-shot-bf`,
  ],
  defaultViewport: { width: 1200, height: 900 },
})
const page = await b.newPage()
await page.goto('http://127.0.0.1:5188/', { waitUntil: 'domcontentloaded' })
const wait = (ms = 1000) => new Promise((r) => setTimeout(r, ms))
await wait(1500)
for (let i = 0; i < 60; i++) {
  await wait(500)
  const n = await page.evaluate(() => {
    let c = 0
    window.__aca?.scene?.traverse((o) => o.isMesh && c++)
    return c
  })
  if (n > 100) break
}
await page.evaluate(() => {
  const sel = document.querySelector('select')
  const opt = [...sel.options].find((o) => (o.textContent ?? '').includes('单体建筑'))
  sel.value = opt.value
  sel.dispatchEvent(new Event('change', { bubbles: true }))
})
await wait(1200)
await page.evaluate((r) => {
  const sels = [...document.querySelectorAll('select')]
  const t = sels.find((s) => [...s.options].some((o) => o.textContent?.trim() === '悬山'))
  const opt = [...t.options].find((o) => o.textContent?.trim() === r)
  t.value = opt.value
  t.dispatchEvent(new Event('change', { bubbles: true }))
}, roof)
await wait(2500)

const data = await page.evaluate(() => {
  const sc = window.__aca.scene
  sc.updateMatrixWorld(true)
  const out = {}
  sc.traverse((o) => {
    if (!o.isMesh || !o.isInstancedMesh) return
    if (!/^(ridge|tile)/.test(o.name)) return
    const arr = []
    const m = new o.matrixWorld.constructor()
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m)
      m.premultiply(o.matrixWorld)
      const e = m.elements
      arr.push({
        p: [e[12], e[13], e[14]].map((v) => +v.toFixed(4)),
        ex: [e[0], e[1], e[2]].map((v) => +v.toFixed(3)),
        ey: [e[4], e[5], e[6]].map((v) => +v.toFixed(3)),
        ez: [e[8], e[9], e[10]].map((v) => +v.toFixed(3)),
        sy: +Math.hypot(e[4], e[5], e[6]).toFixed(3),
      })
    }
    ;(out[o.name] ??= []).push(...arr)
  })
  return out
})
const ends = data['ridge_end.batch'] ?? []
console.log('ridge_end count', ends.length)
for (const e of ends) console.log(JSON.stringify(e))
console.log('--- tiles near corner (tile_circular) ---')
const circ = data['tile_circular.batch'] ?? []
const near = circ
  .filter((c) => c.p[0] > 3.5 && c.p[2] > 3.5)
  .sort((a, b2) => b2.p[0] - a.p[0])
  .slice(0, 12)
for (const n of near) console.log(JSON.stringify(n))
await b.close()
