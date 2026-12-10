/**
 * 斗栱单朵 / 剖面视角：确认平板枋、坐斗、昂的层叠关系
 *   node scripts/shot-dg-detail.mjs
 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 950 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 200)))
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 6000))
const wait = (ms = 800) => new Promise((r) => setTimeout(r, ms))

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

// 前檐柱头在 (2.46, -4.58)，斗栱底面 = 台明 0.8 + 柱高 3.94 = 4.74
// 1) 贴脸看一朵柱头科（从檐外斜上方）
await cam(3.6, 5.65, -1.2, 2.46, 5.25, -4.58)
await shot('docs/render-dg-one.png')

// 2) 正侧视：柱 / 平板枋 / 斗栱 的层叠（沿 x 轴看过去）
await cam(22, 5.1, 0, 0, 5.1, 0)
await shot('docs/render-dg-section.png')

// 3) 从内侧（室内）看正心枋
await cam(2.4, 5.4, 3.5, 2.46, 5.2, -4.58)
await shot('docs/render-dg-inner.png')

await b.close()
