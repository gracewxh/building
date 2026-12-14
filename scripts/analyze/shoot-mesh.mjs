/**
 * 只留某一类网格截图：把其余网格设为不可见，再取 4 个视角。
 *
 *   node scripts/analyze/shoot-mesh.mjs <网格名包含的子串> [屋顶形式] [tag]
 *   node scripts/analyze/shoot-mesh.mjs wangban.bofeng 悬山 bofeng
 *
 * 网格名形如 `wangban.bofeng` / `tile.*`（`Stage.tsx` 里 `o.name = 图层.类型`）。
 * 输出 `D:/tmp/shot-<tag>-{side,eave,ridge,quarter}.png`。
 */
import puppeteer from 'puppeteer-core'

const want = process.argv[2] ?? 'wangban.bofeng'
const roof = process.argv[3] ?? '悬山'
const tag = process.argv[4] ?? want.replace(/[^\w]+/g, '_')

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
page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)))
await page.goto('http://127.0.0.1:5188/', { waitUntil: 'domcontentloaded' })
const wait = (ms = 1000) => new Promise((r) => setTimeout(r, ms))
await wait(1200)
for (let i = 0; i < 80; i++) {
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
const s2 = await page.evaluate((roofName) => {
  const sels = [...document.querySelectorAll('select')]
  const target = sels.find((s) => [...s.options].some((o) => o.textContent?.trim() === '悬山'))
  if (!target) return 'no-roof-select'
  const opt = [...target.options].find((o) => o.textContent?.trim() === roofName)
  if (!opt) return 'no-opt:' + [...target.options].map((o) => o.textContent).join('/')
  target.value = opt.value
  target.dispatchEvent(new Event('change', { bubbles: true }))
  return 'ok'
}, roof)
console.log('roof', s2)
await wait(2500)

const info = await page.evaluate((wantName) => {
  const sc = window.__aca.scene
  sc.updateMatrixWorld(true)
  const hit = []
  sc.traverse((o) => {
    if (!o.isMesh) return
    const keep = o.name.includes(wantName)
    o.visible = keep
    if (keep) hit.push(o.name)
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
  return { names: [...new Set(hit)], min: mn, max: mx }
}, want)
if (!info.names.length) {
  console.log('没有匹配的网格：', want)
  await b.close()
  process.exit(1)
}
console.log(JSON.stringify(info))
const bb = info
const x0 = bb.max[0]
const yMid = (bb.min[1] + bb.max[1]) / 2
const zMid = (bb.min[2] + bb.max[2]) / 2
const span = Math.max(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2])
const aim = async (pos, tgt, out) => {
  await page.evaluate(
    ({ pos, tgt }) => {
      const { camera, controls } = window.__aca
      controls.target.set(tgt[0], tgt[1], tgt[2])
      camera.position.set(pos[0], pos[1], pos[2])
      camera.lookAt(tgt[0], tgt[1], tgt[2])
      controls.update()
    },
    { pos, tgt },
  )
  await wait(700)
  await page.screenshot({ path: out })
}
const D = `D:/tmp/shot-${tag}`
await aim([x0 + span * 1.6, yMid, zMid], [x0, yMid, zMid], `${D}-side.png`)
await aim([x0 + span * 0.35, bb.min[1] + span * 0.25, bb.max[2] + span * 0.3], [x0, yMid, zMid], `${D}-eave.png`)
await aim([x0 + span * 0.3, bb.max[1] - span * 0.15, span * 0.15], [x0, bb.max[1] - span * 0.2, 0], `${D}-ridge.png`)
await aim([x0 + span * 1.1, bb.max[1] + span * 0.7, span * 1.1], [x0 - span * 0.1, yMid, 0], `${D}-quarter.png`)
await b.close()
console.log('ok')
