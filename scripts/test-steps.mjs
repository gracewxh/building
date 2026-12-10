/**
 * 踏跺交互验证：
 *   1. 默认（南 / 明间）→ 1 座
 *   2. 分布切「每间一座」→ 面阔几间就几座
 *   3. 位置切「四周」→ 四面都有
 *   4. 台明高降到 0.4 → 级数减半、进深减半
 * 只读 DOM 操作（select / range）触发 React onChange，再读 three 场景里的踏跺组。
 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1280, height: 900 },
})
const p = await b.newPage()
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 3200))

/** 按 label 文本找行，操作其中的 select / range */
async function setRow(label, value) {
  return p.evaluate(
    (label, value) => {
      const rows = [...document.querySelectorAll('.param-group .row')]
      const row = rows.find((r) => r.querySelector('.k')?.textContent?.trim() === label)
      if (!row) return `未找到行：${label}`
      const el = row.querySelector('select, input[type=range]')
      if (!el) return `未找到控件：${label}`
      // React 受控组件会拦截 value 的实例 setter（value tracker），必须走原型 setter
      const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, String(value))
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
      return 'ok'
    },
    label,
    value,
  )
}

async function stat() {
  return p.evaluate(() => {
    const { scene } = window.__aca || {}
    scene.updateMatrixWorld(true)
    const groups = []
    let boxes = 0
    let prisms = 0
    scene.traverse((o) => {
      if (o.name?.startsWith('step.') && o.type === 'Group') groups.push(o.name)
      if (o.name === 'step.box') boxes++
      if (o.name === 'step.prism') prisms++
    })
    return { units: groups.length, dirs: groups.sort(), boxes, prisms }
  })
}

const log = async (tag) => {
  const s = await stat()
  console.log(tag.padEnd(22), `座数 ${s.units}`, `台阶 ${s.boxes}`, `棱柱 ${s.prisms}`, s.dirs.join(' '))
  return s
}

await log('默认（南/明间）')
console.log('  set span=each  →', await setRow('踏跺分布', 'each'))
await new Promise((r) => setTimeout(r, 900))
await log('每间一座')
console.log('  set side=all   →', await setRow('踏跺位置', 'all'))
await new Promise((r) => setTimeout(r, 900))
await log('四周')
console.log('  set ph=0.4     →', await setRow('台明高', 0.4))
await new Promise((r) => setTimeout(r, 900))
const s = await log('台明高 0.4')

await p.evaluate(() => {
  const { camera, controls, scene } = window.__aca
  controls.target.set(0, 1, 0)
  camera.position.set(16, 14, 20)
  camera.lookAt(controls.target)
  controls.update?.()
  document.querySelector('aside.side').style.display = 'none'
})
await new Promise((r) => setTimeout(r, 600))
await p.screenshot({ path: 'docs/render-step-all.png' })
console.log(s.boxes === s.units * 2 ? '级数提示：台明高 0.4 → 每座 2 级' : `每座级数 ${s.boxes / s.units}`)

// 组合预设：默认关闭踏跺（golden 只剩 repr，无法还原哪一段有台阶），开启后应联动
const ids = await p.evaluate(() => [...document.querySelector('select').options].map((o) => o.value))
const comboId = ids.find((v) => v.includes('垂花门')) || ids[1]
await p.select('select', comboId)
await new Promise((r) => setTimeout(r, 1400))
console.log('组合默认'.padEnd(22), `座数 ${(await stat()).units}`)
await setRow('踏跺位置', 'front')
await new Promise((r) => setTimeout(r, 1200))
console.log('组合开启南向'.padEnd(22), `座数 ${(await stat()).units}`)

await b.close()
