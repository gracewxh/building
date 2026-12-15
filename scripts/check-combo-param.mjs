/**
 * 组合模式参数联动自检（node scripts/check-combo-param.mjs）
 *
 * 回归点：七间重檐歇山「下檐=盝顶、上檐=歇山」。以前动任意参数（含收山）会
 * 把整张白名单从下檐拷给上檐，上檐屋顶形式变盝顶、整层屋面消失。
 * 这里用浏览器断言：改收山后上檐正脊仍在，且实体数不减；改斗口仍能联动生效。
 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1000, height: 700 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.error('[pageerror]', String(e).slice(0, 200)))
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'domcontentloaded' })
await new Promise((r) => setTimeout(r, 8000))
await p.select('select', '七间重檐歇山')
await new Promise((r) => setTimeout(r, 3000))

const count = () => p.evaluate(() => {
  const out = {}
  window.__aca.scene.traverse((o) => {
    if (!o.name) return
    out[o.name] = (out[o.name] || 0) + (o.isInstancedMesh ? o.count : 1)
  })
  return out
})
const setRange = (label, v) => p.evaluate(([label, v]) => {
  const row = [...document.querySelectorAll('.row')].find((r) => r.querySelector('.k')?.textContent?.trim() === label)
  const inp = row?.querySelector('input[type=range]')
  if (!inp) throw new Error(`no slider ${label}`)
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(inp, String(v))
  inp.dispatchEvent(new Event('input', { bubbles: true }))
  inp.dispatchEvent(new Event('change', { bubbles: true }))
}, [label, v])

const before = await count()
if (!before['ridge_top.batch']) throw new Error('基线缺少上檐正脊')
await setRange('收山', 2.5)
await new Promise((r) => setTimeout(r, 2500))
const afterShou = await count()
if (!afterShou['ridge_top.batch']) throw new Error('改收山后上檐正脊消失（组合联动回灌了屋顶形式）')
if (afterShou['tile_flat.batch'] < before['tile_flat.batch']) throw new Error('改收山后瓦面减少')

await setRange('斗口', 0.09)
await new Promise((r) => setTimeout(r, 2500))
const afterDk = await count()
if (!afterDk['ridge_top.batch']) throw new Error('改斗口后上檐正脊消失')
if (afterDk['tile_flat.batch'] === afterShou['tile_flat.batch']) throw new Error('改斗口未联动到子建筑')

console.log('组合参数联动自检：收山/斗口改动后上檐歇山屋面保持，斗口联动生效')
await b.close()
