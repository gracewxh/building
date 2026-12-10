/**
 * 梁架层验收截图。
 *  1. 周围廊斜视：看穿插枋 + 桃尖梁是否成「廊架」
 *  2. 廊下平视：看桃尖梁梁尾是否插进金柱、梁顶是否贴桁
 *  3. 檐口特写：看梁头与柱头科 / 挑檐桁的关系
 *  4. 无斗栱对照：抱头梁
 */
import puppeteer from 'puppeteer-core'
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1200, height: 820 },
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
    const row = [...document.querySelectorAll('.param-group .row')].find((r) => r.querySelector('.k')?.textContent?.trim() === label)
    const el = row.querySelector('input[type=range]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(v))
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }, label, v)
}
const setSelect = async (label, v) => {
  await p.evaluate((label, v) => {
    const row = [...document.querySelectorAll('.param-group .row')].find((r) => r.querySelector('.k')?.textContent?.trim() === label)
    const el = row.querySelector('select')
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, String(v))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }, label, v)
}
const cam = (px, py, pz, tx, ty, tz) =>
  p.evaluate((px, py, pz, tx, ty, tz) => {
    const { camera, controls } = window.__aca
    camera.position.set(px, py, pz)
    controls.target.set(tx, ty, tz)
    controls.update()
  }, px, py, pz, tx, ty, tz)
const shot = async (f) => {
  await new Promise((r) => setTimeout(r, 900))
  await p.screenshot({ path: f })
  console.log('->', f)
}
const stat = () =>
  p.evaluate(() => {
    let beam = 0, tie = 0, kinds = {}
    window.__aca.scene.traverse((o) => {
      if (o.name?.startsWith('beam.')) {
        beam++
        const k = o.name.split('.')[1]
        kinds[k] = (kinds[k] || 0) + 1
      }
      if (o.name?.startsWith('tie.')) tie++
    })
    return { beam, tie, kinds }
  })

// 5 间 + 周围廊
await setRange('面阔间数', 5)
await new Promise((r) => setTimeout(r, 2200))
await setSelect('廊', 'all')
await new Promise((r) => setTimeout(r, 2600))
console.log('周围廊 5间:', await stat())
await cam(11.5, 8.0, -13.0, 0, 5.2, 0)
await shot('docs/render-beam-overview.png')

// 廊下平视（看穿插枋与桃尖梁）
await cam(0, 5.0, -7.6, 0, 5.2, -2.6)
await shot('docs/render-beam-corridor.png')

// 檐口特写（梁头）
await cam(3.2, 5.5, -6.4, 0.2, 5.15, -4.0)
await shot('docs/render-beam-head.png')

// 无斗栱对照（抱头梁）
await setSelect('斗栱做法', '0')
await new Promise((r) => setTimeout(r, 2600))
console.log('一斗三升 5间:', await stat())
await cam(11.5, 7.4, -12.4, 0, 5.0, 0)
await shot('docs/render-beam-nodg.png')

await b.close()
