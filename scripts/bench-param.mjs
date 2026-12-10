/**
 * 参数更新性能基准：连续拖动滑块 N 次，测每次变更的 JS 提交 + 渲染帧耗时。
 * headless swiftshader 的绝对值偏大，但优化前后可对比。
 * 用法：node scripts/bench-param.mjs [url] [次数]
 */
import puppeteer from 'puppeteer-core'

const url = process.argv[2] || 'http://127.0.0.1:5178/'
const rounds = Number(process.argv[3] || 12)
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 900 },
})
const page = await browser.newPage()
await page.goto(url, { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 3500))

const result = await page.evaluate(async (rounds) => {
  const row = [...document.querySelectorAll('.param-group .row')].find(
    (r) => r.querySelector('.k')?.textContent?.trim() === '柱高',
  )
  const input = row?.querySelector('input[type=range]')
  if (!input) return { error: '滑块未找到' }
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  const times = []
  for (let i = 0; i < rounds; i++) {
    const v = i % 2 === 0 ? 4.2 : 5.4
    const t0 = performance.now()
    setter.call(input, String(v))
    input.dispatchEvent(new Event('input', { bubbles: true }))
    // 等两帧：第一帧 React 提交，第二帧 R3F 完成重绘
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)))
    times.push(performance.now() - t0)
  }
  times.sort((a, b) => a - b)
  return {
    rounds,
    median: +times[Math.floor(times.length / 2)].toFixed(1),
    p90: +times[Math.floor(times.length * 0.9)].toFixed(1),
    min: +times[0].toFixed(1),
    max: +times[times.length - 1].toFixed(1),
  }
}, rounds)

console.log(JSON.stringify(result, null, 2))
await browser.close()
