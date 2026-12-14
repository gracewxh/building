/**
 * 雪花钉特写：只留博缝板 + 钉子，按 +X 山面板的 bbox 自动取景，
 * 拍「整体斜视 / 板面正视 / 近景」三张，看六瓣（1 中心 + 6 环）的排布与金颜色。
 *
 *   node scripts/analyze/shoot-nail.mjs <屋顶形式> <tag>
 */
import puppeteer from 'puppeteer-core'

const roof = process.argv[2] ?? '悬山'
const tag = process.argv[3] ?? 'nail'
const D = `D:/tmp/nail-${tag}`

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

const info = await page.evaluate(() => {
  const sc = window.__aca.scene
  sc.updateMatrixWorld(true)
  const lo = [1e9, 1e9, 1e9]
  const hi = [-1e9, -1e9, -1e9]
  const shown = []
  sc.traverse((o) => {
    if (!o.isMesh) return
    const on = /wangban\.bofeng/.test(o.name)
    o.visible = on
    if (!on) return
    shown.push(o.name)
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
  return { lo, hi, shown: shown.sort() }
})
const f = (v) => +v.toFixed(2)
console.log('show', info.shown.join(' '), '| bbox', info.lo.map(f), info.hi.map(f))
const c = info.lo.map((v, i) => (v + info.hi[i]) / 2)
const spanZ = info.hi[2] - info.lo[2]
const spanY = info.hi[1] - info.lo[1]

const aim = async (pos, tgt, out) => {
  await page.evaluate(
    ({ pos, tgt }) => {
      const { camera, controls } = window.__aca
      controls.target.set(tgt[0], tgt[1], tgt[2])
      camera.position.set(pos[0], pos[1], pos[2])
      camera.lookAt(tgt[0], tgt[1], tgt[2])
      camera.fov = 22
      camera.updateProjectionMatrix()
      controls.update()
    },
    { pos, tgt },
  )
  await wait(800)
  await page.screenshot({ path: out })
  console.log('shot', out)
}

// ① 整体斜视：+X 外、偏 +Z 偏上，能同时看到板面与钉子凸起
const d1 = spanZ * 1.25
await aim([c[0] + d1, c[1] + spanY * 0.45, c[2] + d1 * 0.55], [c[0] - 0.3, c[1], c[2]], `${D}-a.png`)
// ② 正视板面（看六瓣排布）
await aim([c[0] + d1 * 1.3, c[1], c[2]], [c[0], c[1], c[2]], `${D}-b.png`)
// ③ 近景：脊端那一朵（y=0，看镜像切割后的球是否完整）
await aim(
  [c[0] + 1.1, info.hi[1] - 0.12, 0.75],
  [c[0] - 0.02, info.hi[1] - 0.34, 0],
  `${D}-c.png`,
)

await b.close()
