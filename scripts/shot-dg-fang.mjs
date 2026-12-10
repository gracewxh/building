/**
 * 斗栱枋子截图：柱头特写（看枋子是否把斗栱连成整体）
 *   node scripts/shot-dg-fang.mjs
 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 950 },
})
const p = await b.newPage()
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

const stat = () =>
  p.evaluate(() => {
    const { scene } = window.__aca
    const c = { dg: 0, fang: 0, pingban: 0 }
    const kinds = {}
    scene.traverse((o) => {
      if (!o.name) return
      if (o.name.startsWith('dg.')) c.dg++
      if (o.name.startsWith('fang.')) {
        c.fang++
        const k = o.name.split('.')[1]
        kinds[k] = (kinds[k] ?? 0) + 1
      }
    })
    return { ...c, kinds }
  })

console.log('3间悬山:', JSON.stringify(await stat()))

// 1) 柱头特写：看枋子
await cam(7.5, 5.4, 8.5, 0, 4.85, 0)
await shot('docs/render-fang-close.png')

// 2) 檐口正视：看挑檐枋 / 正心枋 是否成线
await cam(0, 5.6, 14, 0, 5.0, 0)
await shot('docs/render-fang-front.png')

// 3) 内侧（廊下）：看井口枋 / 里拽枋
await cam(3.2, 5.2, 1.2, 0, 5.0, -4.4)
await shot('docs/render-fang-inner.png')

// 4) 整栋
await cam(14, 9.5, 17, 0, 3.4, 0)
await shot('docs/render-fang-overview.png')

// 5) 7 间歇山：两山枋子 + 山面栱垫板
await setRange('面阔间数', 7)
await wait(1800)
await setSelect('屋顶形式', '2')
await wait(2400)
console.log('7间歇山:', JSON.stringify(await stat()))
await cam(15.5, 6.0, 15.5, 9.2, 5.4, 5.8)
await shot('docs/render-fang-corner.png')

// 6) 换 单翘重昂（三跳），看枋子分层变化
await setSelect('斗栱做法', '4')
await wait(2400)
console.log('单翘重昂:', JSON.stringify(await stat()))
await cam(7.5, 5.6, 8.5, 0, 4.9, 0)
await shot('docs/render-fang-style4.png')

await b.close()
