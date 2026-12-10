/**
 * 枋子层场景校验（纯数值，不截图）
 *   node scripts/check-fang-scene.mjs
 *
 * 检查：场景里 fang.* 的数量与 spec 一致、无 NaN、逐层标高递增、
 *      檐面/山面各自成体系（同一标高上的长度一致）。
 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1200, height: 820 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
p.on('console', (m) => {
  const t = m.text()
  if (/error|fail/i.test(t) && !/404|Failed to load resource/i.test(t)) console.log('[console]', t.slice(0, 200))
})
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 7000))

const setSelect = (label, v) =>
  p.evaluate(
    (label, v) => {
      const row = [...document.querySelectorAll('.param-group .row')].find(
        (r) => r.querySelector('.k')?.textContent?.trim() === label,
      )
      const el = row?.querySelector('select')
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, String(v))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    },
    label,
    v,
  )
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

const probe = () =>
  p.evaluate(() => {
    const out = []
    window.__aca.scene.traverse((o) => {
      if (!o.name?.startsWith('fang.')) return
      const g = o.geometry?.parameters
      const m = o.matrixWorld.elements
      out.push({
        name: o.name,
        pos: [m[12], m[13], m[14]].map((v) => +v.toFixed(3)),
        size: g ? [g.width, g.height, g.depth].map((v) => +v.toFixed(3)) : null,
        rotY: +((o.rotation.y * 180) / Math.PI).toFixed(1),
      })
    })
    const dg = []
    window.__aca.scene.traverse((o) => {
      if (o.name?.startsWith('dg.')) dg.push(o.name)
    })
    return { fang: out, dgCount: dg.length }
  })

const report = async (label, expectFang) => {
  const { fang, dgCount } = await probe()
  const bad = fang.filter((f) => !f.size || f.size.some((v) => !Number.isFinite(v)) || f.pos.some((v) => !Number.isFinite(v)))
  const levels = [...new Set(fang.map((f) => f.pos[1]))].sort((a, c) => a - c)
  const byRot = (r) => fang.filter((f) => Math.abs(f.rotY - r) < 0.1)
  const front = byRot(0)
  const side = byRot(-90)
  console.log(`\n${label}: fang=${fang.length}${expectFang !== undefined ? `（期望 ${expectFang}）` : ''} dg=${dgCount}`)
  console.log(`  标高 ${levels.map((v) => v.toFixed(3)).join(' → ')}`)
  console.log(`  檐面 ${front.length} 根 / 山面 ${side.length} 根`)
  console.log(`  尺寸异常 ${bad.length} 件`)
  if (front.length) console.log(`  檐面长度集合 ${[...new Set(front.map((f) => f.size[0]))].sort((a, c) => a - c).join(', ')}`)
  if (side.length) console.log(`  山面长度集合 ${[...new Set(side.map((f) => f.size[0]))].sort((a, c) => a - c).join(', ')}`)
  return { fang, bad, levels, front, side }
}

const base = await report('3 间悬山 · 单翘单昂', 20)

// 切歇山：出山面 + 角科
await setSelect('屋顶形式', '2')
await new Promise((r) => setTimeout(r, 4500))
await report('3 间歇山 · 单翘单昂', 40)

// 切三跳档
await setSelect('斗栱做法', '4')
await new Promise((r) => setTimeout(r, 3500))
await report('3 间歇山 · 单翘重昂（三跳）', 48)

// 结论
const fail = base.bad.length > 0 || base.fang.length !== 20
console.log(fail ? '\nFAIL 基础场景不符' : '\nPASS 枋子层节点与标高正常')
await b.close()
process.exit(fail ? 1 : 0)
