import puppeteer from 'puppeteer-core'
const out = process.argv[2] || 'docs/render-01.png'
const wait = Number(process.argv[3] || 9000)
/** 第 4 个参数：要点击的按钮文字（如「歇山」），留空则直接截默认画面 */
const clickText = process.argv[4] || ''
/** 第 5/6 个参数：水平/垂直拖拽像素（旋转 OrbitControls 相机） */
const dragX = Number(process.argv[5] || 0)
const dragY = Number(process.argv[6] || 0)
/** `SHOT_SELECT`：按 option value 切换建筑样例（如「四出抱厦」） */
const selectValue = process.env.SHOT_SELECT || ''
/** `SHOT_PARAM`：设置参数滑块，格式 `标签=值`，多个用逗号分隔（如 `柱高=5,面阔间数=5`） */
const paramSpec = process.env.SHOT_PARAM || ''
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1600, height: 1000 },
})
const page = await browser.newPage()
const logs = []
page.on('console', (m) => logs.push(m.type() + ': ' + m.text()))
page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message))
await page.goto(process.env.SHOT_URL || 'http://127.0.0.1:5178/', { waitUntil: 'networkidle2', timeout: 90000 })
await new Promise((r) => setTimeout(r, wait))
if (selectValue) {
  await page.select('select[aria-label="建筑样例"]', selectValue)
  console.log(`selected ${selectValue}`)
  await new Promise((r) => setTimeout(r, 3500))
}
if (paramSpec) {
  const specs = paramSpec.split(',').map((s) => {
    const [label, value] = s.split('=')
    return { label: label.trim(), value: Number(value) }
  }).filter((s) => s.label && isFinite(s.value))
  const res = await page.evaluate((list) => {
    const out = []
    for (const { label, value } of list) {
      const rows = [...document.querySelectorAll('.param-group .row')]
      const row = rows.find((r) => r.querySelector('.k')?.textContent?.trim() === label)
      const input = row?.querySelector('input[type="range"], select')
      if (!input) { out.push(label + ':not-found'); continue }
      // React 受控组件需要走原生 setter + input/change 事件
      const proto = Object.getPrototypeOf(input)
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
      setter?.call(input, String(value))
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
      out.push(label + ':' + value)
    }
    return out
  }, specs)
  console.log('params', res.join(' '))
  await new Promise((r) => setTimeout(r, 3000))
}
if (clickText) {
  const hit = await page.evaluate((txt) => {
    const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === txt)
    if (!btn) return false
    btn.click()
    return true
  }, clickText)
  console.log(hit ? `clicked ${clickText}` : `button not found: ${clickText}`)
  await new Promise((r) => setTimeout(r, 2500))
}
if (dragX || dragY) {
  await page.mouse.move(760, 520)
  await page.mouse.down()
  await page.mouse.move(760 + dragX, 520 + dragY, { steps: 24 })
  await page.mouse.up()
  await new Promise((r) => setTimeout(r, 1500))
}
/** 第 7 个参数 / `SHOT_ZOOM`：滚轮缩放格数，正数拉近（OrbitControls dolly） */
const zoom = Number(process.argv[7] || process.env.SHOT_ZOOM || 0)
if (zoom) {
  // 缩放中心跟着拖拽终点走，否则转角会被推出画面
  const zx = Math.max(60, Math.min(1540, 760 - dragX))
  const zy = Math.max(60, Math.min(940, 520 - dragY))
  await page.mouse.move(zx, zy)
  for (let i = 0; i < Math.abs(zoom); i++) {
    await page.mouse.wheel({ deltaY: zoom > 0 ? -120 : 120 })
    await new Promise((r) => setTimeout(r, 60))
  }
  await new Promise((r) => setTimeout(r, 1200))
}
await page.screenshot({ path: out })
console.log(logs.slice(0, 50).join('\n'))
await browser.close()
