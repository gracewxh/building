/**
 * 歇山垂脊/排山勾滴特写：只留瓦与脊，凑到 +x 山面檐口一角。
 *
 *   node scripts/analyze/shoot-tile-hip.mjs [屋顶形式] [tag]
 */
import puppeteer from 'puppeteer-core'

const roof = process.argv[2] ?? '歇山'
const tag = process.argv[3] ?? 'now'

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
  sc.traverse((o) => {
    if (!o.isMesh) return
    o.visible = /^(tile|ridge)/.test(o.name)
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
  return { min: mn, max: mx }
})
console.log(JSON.stringify(info))
const { min, max } = info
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
// 山面檐角：x 取最大，进深取 +z（前坡），标高取檐口附近
const x = max[0]
const z = max[2]
const y = min[1] + (max[1] - min[1]) * 0.18
// 1) 从山面外侧看檐角（对应截图角度）
await aim([x + 3.2, y + 2.4, z + 2.6], [x - 0.6, y + 0.4, z - 1.2], `D:/tmp/tilehip-${tag}-1.png`)
// 2) 更正的山面正视
await aim([x + 5, y + 1.2, z * 0.5], [x, y + 0.6, z * 0.45], `D:/tmp/tilehip-${tag}-2.png`)
// 3) 从山面往里看垂脊内侧
await aim([x + 2.2, y + 3.6, z * 0.2], [x - 0.8, y + 2.2, z * 0.25], `D:/tmp/tilehip-${tag}-3.png`)
// 4) 山面靠山尖那一段（y=0 侧，看瓦面是否够到垂脊）
const y0 = min[1] + (max[1] - min[1]) * 0.34
await aim([x + 1.6, y0 + 1.4, 1.4], [x - 0.3, y0 - 0.2, 0], `D:/tmp/tilehip-${tag}-4.png`)
// 5) 山面正视（从 +x 垂直看，投影平面 = (进深, 标高)）
await aim([x + 6, (min[1] + max[1]) / 2, 0], [x, (min[1] + max[1]) / 2, 0], `D:/tmp/tilehip-${tag}-5.png`)
await b.close()
console.log('ok')
