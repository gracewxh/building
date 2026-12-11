/** 批量核对：每个示例的 jinfang.* 对象数 vs spec 期望件数 */
import puppeteer from 'puppeteer-core'

const EXPECT = JSON.parse(process.argv[2] || '{}')
const names = Object.keys(EXPECT)

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1200, height: 900 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 200)))
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'domcontentloaded' })
await new Promise((r) => setTimeout(r, 9000))

const setSample = (name) =>
  p.evaluate((name) => {
    // 只认样例下拉（第一个 select）；别误命中「屋面样式」里的同名选项（如"硬山卷棚"）
    const el = document.querySelectorAll('select')[0]
    if (!el) return false
    const opt = [...el.options].find((o) => o.textContent.trim() === name)
    if (!opt) return false
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, opt.value)
    el.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  }, name)

const count = () =>
  p.evaluate(() => {
    const { scene } = window.__aca
    let n = 0
    const ids = []
    scene.traverse((o) => {
      if (o.name && o.name.startsWith('jinfang.')) { n++; ids.push(o.name) }
    })
    return { n, ids }
  })

let bad = 0
for (const name of names) {
  const ok = await setSample(name)
  if (!ok) { console.log('SKIP', name, '（UI 无此样例）'); continue }
  await new Promise((r) => setTimeout(r, 2600))
  const { n, ids } = await count()
  const exp = EXPECT[name]
  const flag = n === exp ? 'OK ' : 'BAD'
  if (n !== exp) bad++
  console.log(`${flag} ${name}  render=${n} spec=${exp}${n !== exp ? ' ' + ids.slice(0, 3).join(',') : ''}`)
}
console.log(bad ? `不匹配 ${bad} 个` : '全部匹配')
await b.close()
