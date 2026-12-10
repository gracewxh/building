/**
 * 廊的四种做法对比截图：前廊 / 前后廊 / 两山廊 / 周围廊（5 间 × 3 进深）
 * 视角固定，只换下拉值，便于看柱高差异。
 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 900 },
})
const p = await b.newPage()
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 4800))

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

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

const setHall = (v) =>
  p.evaluate((v) => {
    const row = [...document.querySelectorAll('.param-group .row')].find(
      (r) => r.querySelector('.k')?.textContent?.trim() === '廊',
    )
    const el = row?.querySelector('select')
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, v)
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }, v)

const cam = () =>
  p.evaluate(() => {
    const c = window.__aca.camera
    c.position.set(6, 7.6, -36)
    c.lookAt(0, 3.2, 0)
  })

await setRange('面阔间数', 5)
await wait(1300)

const shots = [
  ['none', 'docs/render-hallway-0-none.png'],
  ['front', 'docs/render-hallway-1-front.png'],
  ['front_back', 'docs/render-hallway-2-frontback.png'],
  ['east_west', 'docs/render-hallway-3-side.png'],
  ['all', 'docs/render-hallway-4-around.png'],
]
for (const [v, f] of shots) {
  await setHall(v)
  await wait(1200)
  await cam()
  await wait(500)
  await p.screenshot({ path: f })
}
console.log('done')
await b.close()
