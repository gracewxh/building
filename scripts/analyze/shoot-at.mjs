/**
 * 定点特写：按显式相机/目标点拍摄（只留瓦 + 脊）。
 *
 *   node scripts/analyze/shoot-at.mjs <屋顶形式> <tag> <camX,camY,camZ> <tgtX,tgtY,tgtZ> [隐藏正则]
 */
import puppeteer from 'puppeteer-core'

const roof = process.argv[2] ?? '歇山'
const tag = process.argv[3] ?? 'at'
const cam = (process.argv[4] ?? '10,1.4,8.6').split(',').map(Number)
const tgt = (process.argv[5] ?? '8.9,0.3,7').split(',').map(Number)
const hide = process.argv[6] ?? ''
const D = `D:/tmp/at-${tag}`

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--no-sandbox',
    `--user-data-dir=${process.env.TEMP ?? '.'}/wb-shot-bf`,
  ],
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
const names = await page.evaluate((hideRe) => {
  const sc = window.__aca.scene
  const re = hideRe ? new RegExp(hideRe) : null
  const shown = []
  sc.traverse((o) => {
    if (!o.isMesh) return
    o.visible = /^(tile|ridge|corner)/.test(o.name) && !(re && re.test(o.name))
    if (o.visible) shown.push(o.name)
  })
  return shown.sort()
}, hide)
console.log(JSON.stringify(names))
const aim = async (pos, target, out) => {
  await page.evaluate(
    ({ pos, target }) => {
      const { camera, controls } = window.__aca
      controls.target.set(target[0], target[1], target[2])
      camera.position.set(pos[0], pos[1], pos[2])
      camera.lookAt(target[0], target[1], target[2])
      camera.updateProjectionMatrix()
      controls.update()
    },
    { pos, target },
  )
  await wait(700)
  console.log('cam', await page.evaluate(() => { const c = window.__aca.camera; const t = window.__aca.controls.target; return [c.position.x, c.position.y, c.position.z, t.x, t.y, t.z].map(v => +v.toFixed(2)) }))
  await page.screenshot({ path: out })
}
await aim(cam, tgt, `${D}.png`)
await b.close()
console.log('ok', `${D}.png`)
