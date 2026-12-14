/**
 * 山花板特写：只留 `wangban|tile|ridge`，从 +X 山面正视 + 斜上看板与博缝板的关系。
 *
 *   node scripts/analyze/shoot-shanhua.mjs [屋顶形式] [tag]
 */
import puppeteer from 'puppeteer-core'

const roof = process.argv[2] ?? '歇山'
const tag = process.argv[3] ?? 'sh'
const D = `D:/tmp/shanhua-${tag}`

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox', `--user-data-dir=${process.env.TEMP ?? '.'}/wb-shot-bf`],
  defaultViewport: { width: 1400, height: 1000 },
})
const page = await b.newPage()
page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 200)))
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

const info = await page.evaluate(() => {
  const sc = window.__aca.scene
  sc.updateMatrixWorld(true)
  const lo = [1e9, 1e9, 1e9]
  const hi = [-1e9, -1e9, -1e9]
  const shown = []
  sc.traverse((o) => {
    if (!o.isMesh) return
    o.visible = /^(wangban|tile|ridge)/.test(o.name)
    if (!o.visible) return
    shown.push(o.name)
    if (!/^wangban\.shanhua/.test(o.name)) return
    const pos = o.geometry.getAttribute('position')
    const v = new o.position.constructor()
    for (let i = 0; i < pos.count; i++) {
      v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(o.matrixWorld)
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], v.getComponent(k))
        hi[k] = Math.max(hi[k], v.getComponent(k))
      }
    }
  })
  return { shown: shown.filter((n) => /shanhua/.test(n)), lo, hi }
})
console.log('shanhua meshes', JSON.stringify(info.shown), 'bbox', info.lo.map((v) => +v.toFixed(3)), info.hi.map((v) => +v.toFixed(3)))

const aim = async (pos, target, out) => {
  await page.evaluate(
    ({ pos, target }) => {
      const { camera, controls } = window.__aca
      controls.maxDistance = 1e4
      controls.minDistance = 0
      controls.target.set(target[0], target[1], target[2])
      camera.position.set(pos[0], pos[1], pos[2])
      camera.lookAt(target[0], target[1], target[2])
      camera.updateProjectionMatrix()
      controls.update()
    },
    { pos, target },
  )
  await wait(700)
  console.log('cam', await page.evaluate(() => { const c = window.__aca.camera; return [c.position.x, c.position.y, c.position.z].map((v) => +v.toFixed(2)) }))
  await page.screenshot({ path: out })
  console.log('shot', out)
}
const cx = (info.lo[0] + info.hi[0]) / 2
const cy = (info.lo[1] + info.hi[1]) / 2
const cz = (info.lo[2] + info.hi[2]) / 2
// ① 山面正视（沿 −X 看板面）
await aim([cx + 7.5, cy + 1.0, cz], [cx, cy, cz], `${D}-a.png`)
// ② 斜上：看板与博缝板、望板的搭接
await aim([cx + 5.0, cy + 3.4, cz + 4.2], [cx - 0.5, cy, cz - 0.3], `${D}-b.png`)
// ③ 低角度：看板底与裁切线
await aim([cx + 6.0, cy - 0.2, cz + 2.2], [cx, cy, cz - 0.1], `${D}-c.png`)
await b.close()
console.log('ok')
