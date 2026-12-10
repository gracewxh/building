/**
 * 参数预设端到端测试：改参数 → 保存 → 再改 → 载入 → 校验恢复。
 * 用法：node scripts/test-presets.mjs [url]
 */
import puppeteer from 'puppeteer-core'

const url = process.argv[2] || 'http://127.0.0.1:5178/'
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1600, height: 1000 },
})
const page = await browser.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(url, { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 2500))

const setSlider = (label, value) =>
  page.evaluate(
    ({ label, value }) => {
      const row = [...document.querySelectorAll('.param-group .row')].find(
        (r) => r.querySelector('.k')?.textContent?.trim() === label,
      )
      const input = row?.querySelector('input[type=range]')
      if (!input) return false
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(input, String(value))
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
      return true
    },
    { label, value },
  )
const readSlider = (label) =>
  page.evaluate((label) => {
    const row = [...document.querySelectorAll('.param-group .row')].find(
      (r) => r.querySelector('.k')?.textContent?.trim() === label,
    )
    return Number(row?.querySelector('input[type=range]')?.value)
  }, label)

await setSlider('柱高', 5.5)
await new Promise((r) => setTimeout(r, 400))
await page.type('.preset-name', '测试方案')
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '保存')
  btn?.click()
})
await new Promise((r) => setTimeout(r, 500))
const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('aca-presets-v1') || '[]'))
console.log('保存后 localStorage 条数:', stored.length, '柱高:', stored[0]?.params?.pillar_height)

await setSlider('柱高', 3.0)
await new Promise((r) => setTimeout(r, 400))
const beforeLoad = await readSlider('柱高')

await page.click('.preset-load')
await new Promise((r) => setTimeout(r, 600))
const afterLoad = await readSlider('柱高')
console.log('载入前柱高:', beforeLoad, '载入后柱高:', afterLoad)

const ok = stored.length === 1 && Math.abs(stored[0].params.pillar_height - 5.5) < 1e-6 && afterLoad === 5.5 && errors.length === 0
console.log(ok ? 'PASS 预设保存/载入闭环正常' : `FAIL errors=${JSON.stringify(errors)}`)
await browser.close()
process.exit(ok ? 0 : 1)
