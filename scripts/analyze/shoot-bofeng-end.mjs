/**
 * 博缝板檐下端头特写：自动定位 `wangban.bofeng` 的檐口端（y 最大处），
 * 从山面外侧 / 檐口斜下方各拍一张，看端头造型。
 *
 *   node scripts/analyze/shoot-bofeng-end.mjs <屋顶形式> <tag> [只显示正则] [隐藏正则]
 */
import puppeteer from 'puppeteer-core'

const roof = process.argv[2] ?? '歇山'
const tag = process.argv[3] ?? 'bf'
const show = process.argv[4] ?? 'wangban|tile|ridge'
const hide = process.argv[5] ?? ''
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

const info = await page.evaluate(
  ({ showRe, hideRe }) => {
    const sc = window.__aca.scene
    sc.updateMatrixWorld(true)
    const re = new RegExp(showRe)
    const hre = hideRe ? new RegExp(hideRe) : null
    const shown = []
    sc.traverse((o) => {
      if (!o.isMesh) return
      o.visible = re.test(o.name) && !(hre && hre.test(o.name))
      if (o.visible) shown.push(o.name)
    })
    // 场景轴：three 的 y 是标高、z 是进深（模型 (x,y,z) → three (x,z,y)）。
    // 檐口端 = 进深最大处；再取该处最低点当取景目标。
    const hit = []
    const bbox = []
    sc.traverse((o) => {
      if (!o.isMesh || !/wangban\.bofeng/.test(o.name)) return
      const pos = o.geometry.getAttribute('position')
      const v = new o.position.constructor()
      const pts = []
      for (let i = 0; i < pos.count; i++) {
        v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(o.matrixWorld)
        if (v.x > 0) pts.push(v.clone())
      }
      if (!pts.length) return
      const mn = [Infinity, Infinity, Infinity]
      const mx = [-Infinity, -Infinity, -Infinity]
      for (const p of pts)
        for (const k of ['x', 'y', 'z'].keys()) {
          const c = p[['x', 'y', 'z'][k]]
          mn[k] = Math.min(mn[k], c)
          mx[k] = Math.max(mx[k], c)
        }
      bbox.push({ mn: mn.map((x) => +x.toFixed(2)), mx: mx.map((x) => +x.toFixed(2)) })
      const deep = Math.max(...pts.map((p) => p.z))
      const near = pts.filter((p) => p.z > deep - 0.35)
      const low = near.reduce((a, p) => (p.y < a.y ? p : a))
      hit.push([+low.x.toFixed(3), +low.y.toFixed(3), +low.z.toFixed(3)])
    })
    return { shown: shown.sort(), ends: hit, bbox }
  },
  { showRe: show, hideRe: hide },
)
console.log(JSON.stringify(info.shown))
console.log('eave end', JSON.stringify(info.ends), 'bbox', JSON.stringify(info.bbox))

const tgt = info.ends[0] ?? [9, 0, 3]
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
  await page.screenshot({ path: out })
  console.log('shot', out)
}

await aim([tgt[0] + 1.9, tgt[1] + 1.3, tgt[2] + 1.5], [tgt[0], tgt[1] + 0.25, tgt[2] - 0.15], `${D}-a.png`)
await aim([tgt[0] + 1.1, tgt[1] + 0.55, tgt[2] + 2.6], [tgt[0], tgt[1] + 0.2, tgt[2] - 0.2], `${D}-b.png`)
await aim([tgt[0] + 2.6, tgt[1] + 0.1, tgt[2] + 0.5], [tgt[0], tgt[1] + 0.2, tgt[2] - 0.1], `${D}-c.png`)
// 只留望板、沿 −X 正视：直接看板面轮廓（端头造型）
await page.evaluate((re) => {
  const r = new RegExp(re)
  window.__aca.scene.traverse((o) => {
    if (o.isMesh) o.visible = r.test(o.name)
  })
}, show)
await aim([tgt[0] + 3.2, tgt[1] + 0.9, tgt[2] - 0.6], [tgt[0], tgt[1] + 0.9, tgt[2] - 0.6], `${D}-d.png`)
await aim([tgt[0] + 2.2, tgt[1] + 0.15, tgt[2] + 1.5], [tgt[0], tgt[1] + 0.45, tgt[2] - 0.1], `${D}-e.png`)
await b.close()
console.log('ok', D)
