/**
 * 角科朝向 + 枋子立面的定点验收。
 *
 * 三张图：
 *  1. 转角俯视（正上方，略偏）：看角科的两翼是否各顺一个檐面、45° 朝外
 *  2. 转角斜俯（把相机压到斗栱高度附近）：看角科与两侧檐口柱头科是否衔接
 *  3. 檐口正视近景：看枋子截面是不是「立起来」（高 > 厚）
 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1280, height: 860 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log('PAGEERROR', e.message))
p.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('404')) console.log('CONSOLE', m.text())
})
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 6000))

const setRange = async (label, v) => {
  await p.evaluate((label, v) => {
    const row = [...document.querySelectorAll('.param-group .row')].find(
      (r) => r.querySelector('.k')?.textContent?.trim() === label,
    )
    const el = row.querySelector('input[type=range]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(v))
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }, label, v)
}
const setSelect = async (label, v) => {
  await p.evaluate((label, v) => {
    const row = [...document.querySelectorAll('.param-group .row')].find(
      (r) => r.querySelector('.k')?.textContent?.trim() === label,
    )
    const el = row.querySelector('select')
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, String(v))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }, label, v)
}
const cam = (px, py, pz, tx, ty, tz) =>
  p.evaluate(
    (px, py, pz, tx, ty, tz) => {
      const { camera, controls } = window.__aca
      camera.position.set(px, py, pz)
      controls.target.set(tx, ty, tz)
      controls.update()
    },
    px, py, pz, tx, ty, tz,
  )
const shot = async (f) => {
  await new Promise((r) => setTimeout(r, 900))
  await p.screenshot({ path: f })
  console.log('->', f)
}

// 7 间歇山：四个转角都有角科
await setRange('面阔间数', 7)
await new Promise((r) => setTimeout(r, 2500))
await setSelect('屋顶形式', 2)
await new Promise((r) => setTimeout(r, 3000))

// 相机看东北角：x=+7.6, y=−5.1 附近（进深 3 间 → halfY ≈ 5.1）
const box = await p.evaluate(() => {
  const r = { x: 0, y: 0 }
  const g = window.__aca.scene.getObjectByName('dg.corner.0')
  if (g) {
    const w = new (window.__aca.THREE || Object)()
    void w
    g.getWorldPosition?.(new (g.position.constructor)())
    r.x = g.position.x
    r.y = g.position.z
  }
  return r
})
console.log('corner.0 世界位置', box)

// 1) 俯视：相机在角科正上方 12m，目标角科
await cam(15.0, 12.0, -13.0, 7.6, 5.6, -5.2)
await shot('docs/render-corner-top.png')

// 2) 斜俯近景
await cam(13.4, 7.4, -9.6, 7.6, 5.5, -5.2)
await shot('docs/render-corner-close.png')

// 3) 檐口正视近景（看枋子立面）
await cam(0, 5.0, -9.2, 0, 5.15, -5.1)
await shot('docs/render-fang-upright.png')

await b.close()
