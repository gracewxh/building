/**
 * 翼角特写：只留瓦 / 脊，凑到 +x 前坡檐角。
 *
 *   node scripts/analyze/shoot-corner.mjs [屋顶形式] [tag] [隐藏节点正则]
 */
import puppeteer from 'puppeteer-core'

const roof = process.argv[2] ?? '歇山'
const tag = process.argv[3] ?? 'corner'
const hide = process.argv[4] ?? ''

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--no-sandbox',
    `--user-data-dir=${process.env.TEMP ?? '.'}/wb-shot-bf`,
  ],
  defaultViewport: { width: 1600, height: 1200 },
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

const info = await page.evaluate((hideRe) => {
  const sc = window.__aca.scene
  sc.updateMatrixWorld(true)
  const re = hideRe ? new RegExp(hideRe) : null
  const shown = new Set()
  sc.traverse((o) => {
    if (!o.isMesh) return
    const showTiles = /^(tile|ridge|corner)/.test(o.name)
    o.visible = showTiles && !(re && re.test(o.name))
    if (o.visible) shown.add(o.name)
  })
  const mn = [Infinity, Infinity, Infinity]
  const mx = [-Infinity, -Infinity, -Infinity]
  sc.traverse((o) => {
    if (!o.isMesh || !o.visible) return
    const pos = o.geometry.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const v = new o.position.constructor().fromBufferAttribute(pos, i)
      v.applyMatrix4(o.matrixWorld)
      for (let k = 0; k < 3; k++) {
        mn[k] = Math.min(mn[k], v.getComponent(k))
        mx[k] = Math.max(mx[k], v.getComponent(k))
      }
    }
  })
  return { names: [...shown].sort(), min: mn, max: mx }
}, hide)
console.log(JSON.stringify(info.names.slice(0, 20)), info.names.length)
const { min, max } = info
const aim = async (pos, tgt, out) => {
  await page.evaluate(
    ({ pos, tgt }) => {
      const { camera, controls } = window.__aca
      controls.target.set(tgt[0], tgt[1], tgt[2])
      camera.position.set(pos[0], pos[1], pos[2])
      camera.updateProjectionMatrix()
      camera.lookAt(tgt[0], tgt[1], tgt[2])
      controls.update()
    },
    { pos, tgt },
  )
  await wait(700)
  await page.screenshot({ path: out })
}
// 檐角 = x 最大、进深 +z 最大处；标高取檐口
const cx = max[0]
const cz = max[2]
const cy = min[1] + (max[1] - min[1]) * 0.12
const D = `D:/tmp/corner-${tag}`
await aim([cx + 2.2, cy + 1.6, cz + 1.8], [cx - 0.9, cy + 0.5, cz - 0.9], `${D}-a.png`)
await aim([cx + 1.4, cy + 2.4, cz + 0.4], [cx - 1.2, cy + 0.6, cz - 1.2], `${D}-b.png`)
await aim([cx + 1.0, cy + 1.0, cz + 2.6], [cx - 1.4, cy + 0.4, cz - 1.4], `${D}-c.png`)
await b.close()
console.log('ok')
