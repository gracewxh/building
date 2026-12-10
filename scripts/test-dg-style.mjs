/**
 * 六档斗栱切换测试：逐档切 dg_style，确认资产加载成功、实例数不变、无 404
 *   node scripts/test-dg-style.mjs
 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 950 },
})
const p = await b.newPage()
const bad = []
p.on('response', (r) => {
  if (r.status() >= 400 && !r.url().includes('favicon')) bad.push(`${r.status()} ${r.url()}`)
})
p.on('pageerror', (e) => bad.push(`pageerror ${String(e).slice(0, 160)}`))
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 6000))
const wait = (ms = 1200) => new Promise((r) => setTimeout(r, ms))

const setSelect = (label, v) =>
  p.evaluate(
    (label, v) => {
      const row = [...document.querySelectorAll('.param-group .row')].find(
        (r) => r.querySelector('.k')?.textContent?.trim() === label,
      )
      const el = row?.querySelector('select')
      if (!el) return 'NO_SELECT'
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, String(v))
      el.dispatchEvent(new Event('change', { bubbles: true }))
      return el.value
    },
    label,
    v,
  )

const stat = () =>
  p.evaluate(() => {
    const { scene } = window.__aca
    let mesh = 0
    const kinds = {}
    scene.traverse((o) => {
      if (o.name?.startsWith('dg.')) {
        const k = o.name.split('.')[1]
        kinds[k] = (kinds[k] ?? 0) + 1
      }
      if (o.isMesh && o.name?.startsWith('dg')) mesh++
    })
    return { kinds, mesh }
  })

const names = ['一斗三升', '斗口单昂', '单翘单昂', '斗口重昂', '单翘重昂', '宋·四铺作']
for (let s = 0; s < 6; s++) {
  const got = await setSelect('斗栱做法', s)
  await wait(1600)
  const st = await stat()
  console.log(`style=${s} (${names[s]}) select=${got} 实例=${JSON.stringify(st.kinds)}`)
}

// 4 坡顶：角科
await setSelect('屋顶形式', '2')
await wait(2200)
console.log('歇山:', JSON.stringify(await stat()))

console.log(bad.length ? `\n异常 ${bad.length}:\n` + bad.slice(0, 8).join('\n') : '\n无 404 / 页面错误')
await b.close()
