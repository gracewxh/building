/**
 * 博缝板轮廓正视：只留 `wangban.bofeng`，相机拉到 −X 方向极远处 + 小 fov，
 * 近似正交地看山面，直接量端头波浪的剪影。
 *
 *   node scripts/analyze/shoot-bofeng-profile.mjs <屋顶形式> <tag> [fov] [半宽m]
 */
import puppeteer from 'puppeteer-core'

const roof = process.argv[2] ?? '歇山'
const tag = process.argv[3] ?? 'prof'
const fov = Number(process.argv[4] ?? 6)
const half = Number(process.argv[5] ?? 1.6)
const D = `D:/tmp/bofeng-${tag}`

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

const end = await page.evaluate(() => {
  const sc = window.__aca.scene
  sc.updateMatrixWorld(true)
  // 只看 +X 山面：取这块板的 bbox（板 + 钉子都在这里）
  const lo = [1e9, 1e9, 1e9]
  const hi = [-1e9, -1e9, -1e9]
  sc.traverse((o) => {
    if (!o.isMesh || !/wangban\.bofeng/.test(o.name)) return
    const pos = o.geometry.getAttribute('position')
    const v = new o.position.constructor()
    for (let i = 0; i < pos.count; i++) {
      v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(o.matrixWorld)
      if (v.x < 0) continue
      lo[0] = Math.min(lo[0], v.x); hi[0] = Math.max(hi[0], v.x)
      lo[1] = Math.min(lo[1], v.y); hi[1] = Math.max(hi[1], v.y)
      lo[2] = Math.min(lo[2], v.z); hi[2] = Math.max(hi[2], v.z)
    }
  })
  return { lo, hi }
})
const tgt = [
  (end.lo[0] + end.hi[0]) / 2,
  (end.lo[1] + end.hi[1]) / 2,
  (end.lo[2] + end.hi[2]) / 2,
]
console.log('bbox', end.lo.map((v) => +v.toFixed(2)), end.hi.map((v) => +v.toFixed(2)))
console.log('tgt', tgt.map((v) => +v.toFixed(3)))

await page.evaluate(
  ({ tgt, fov, half }) => {
    const { camera, controls } = window.__aca
    const scene = window.__aca.scene
    scene.traverse((o) => {
      if (o.isMesh) o.visible = /wangban\.bofeng/.test(o.name)
    })
    const dist = (half / Math.tan(((fov / 2) * Math.PI) / 180)) * 0.72
    camera.fov = fov
    controls.target.set(tgt[0], tgt[1], tgt[2])
    camera.position.set(tgt[0] + dist, tgt[1], tgt[2])
    camera.lookAt(tgt[0], tgt[1], tgt[2])
    camera.updateProjectionMatrix()
    controls.update()
  },
  { tgt, fov, half },
)
await wait(900)
await page.screenshot({ path: `${D}-x.png` })
console.log('shot', `${D}-x.png`)
await b.close()
