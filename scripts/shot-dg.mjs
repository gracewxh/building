/**
 * 斗栱层截图：柱头特写 / 角科 / 整栋外观
 *   node scripts/shot-dg.mjs
 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 950 },
})
const p = await b.newPage()
p.on('console', (m) => {
  const t = m.text()
  if (/error|Error|fail/i.test(t)) console.log('[page]', t.slice(0, 200))
})
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 6000))
const wait = (ms = 1000) => new Promise((r) => setTimeout(r, ms))

const setRange = (label, v) =>
  p.evaluate(
    (label, v) => {
      const row = [...document.querySelectorAll('.param-group .row')].find(
        (r) => r.querySelector('.k')?.textContent?.trim() === label,
      )
      const el = row?.querySelector('input[type=range]')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(v))
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    },
    label,
    v,
  )

const setSelect = (label, v) =>
  p.evaluate(
    (label, v) => {
      const row = [...document.querySelectorAll('.param-group .row')].find(
        (r) => r.querySelector('.k')?.textContent?.trim() === label,
      )
      const el = row?.querySelector('select')
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, v)
      el.dispatchEvent(new Event('change', { bubbles: true }))
    },
    label,
    v,
  )

const cam = (x, y, z, tx = 0, ty = 3.0, tz = 0) =>
  p.evaluate(
    ([x, y, z, tx, ty, tz]) => {
      const { camera, controls } = window.__aca
      camera.position.set(x, y, z)
      controls.target.set(tx, ty, tz)
      camera.lookAt(tx, ty, tz)
    },
    [x, y, z, tx, ty, tz],
  )

const shot = async (path) => {
  await wait(700)
  await p.screenshot({ path })
  console.log('->', path)
}

// 场景统计：斗栱实例数
const stat = () =>
  p.evaluate(() => {
    const { scene } = window.__aca
    let n = 0
    const names = {}
    scene.traverse((o) => {
      if (o.name && o.name.startsWith('dg.')) {
        n++
        const k = o.name.split('.')[1]
        names[k] = (names[k] ?? 0) + 1
      }
    })
    return { total: n, ...names }
  })

console.log('实例:', await stat())

// 1) 柱头特写（3 间悬山）
await cam(7.5, 5.4, 8.5, 0, 4.85, 0)
await shot('docs/render-dg-close.png')

// 2) 正视檐口
await cam(0, 5.2, 15, 0, 4.9, 0)
await shot('docs/render-dg-front.png')

// 3) 整栋
await cam(14, 9.5, 17, 0, 3.4, 0)
await shot('docs/render-dg-overview.png')

// 4) 5 间歇山：出角科
await setRange('面阔间数', 5)
await wait(1800)
await setSelect('屋顶形式', '2')
await wait(2200)
console.log('5间歇山实例:', await stat())
await cam(14, 9.2, 17, 0, 5.2, 0)
await shot('docs/render-dg-xieshan.png')

await cam(15.5, 5.6, 15.5, 9.2, 5.1, 5.8)
await shot('docs/render-dg-corner.png')

await b.close()
