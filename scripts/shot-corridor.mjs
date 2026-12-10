/**
 * 廊宽截图：面板里的「廊宽」块 + 廊深/廊宽改动后的外观
 *   node scripts/shot-corridor.mjs
 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 950 },
})
const p = await b.newPage()
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 4200))
const wait = (ms = 1000) => new Promise((r) => setTimeout(r, ms))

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
  await wait(600)
  await p.screenshot({ path })
  console.log('->', path)
}

// 1) 3 间 · 周围廊：默认廊深
await setSelect('廊', 'all')
await wait(1400)
await cam(8.6, 5.4, -21, 0, 2.6, 0)
await shot('docs/render-corridor-a.png')

// 2) 面板放大：廊宽块（裁切右侧）
await p.screenshot({ path: 'docs/_corridor-panel.png', clip: { x: 1010, y: 250, width: 380, height: 640 } })
console.log('-> panel crop')

// 3) 廊深拉宽 2.82 → 3.6（金柱随之升高）
await setRange('廊深（前后）', 3.6)
await wait(1400)
await cam(8.6, 5.4, -21, 0, 2.6, 0)
await shot('docs/render-corridor-b.png')

// 4) 5 间 · 周围廊：廊宽切到梢间
await setRange('面阔间数', 5)
await wait(1500)
await setSelect('廊', 'all')
await wait(1200)
await cam(13, 7.4, -30, 0, 2.8, 0)
await shot('docs/render-corridor-c.png')

console.log(
  await p.evaluate(() => document.querySelector('.corridor-box')?.innerText.replace(/\n/g, ' / ')),
)
await b.close()
