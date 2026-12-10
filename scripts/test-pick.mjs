/**
 * 踏跺点选验收：真实鼠标点击柱子，走完整 raycast → onClick → pickPillar 链路。
 *
 *   1. 点 0/0 + 1/0（南面相邻檐柱）→ 新增一座
 *   2. 再点同样两根 → 删除回原来的
 *   3. 点 1/1 + 2/1（内檐，y=1）→ 拒绝
 *   4. 点 3/1 + 3/2（东面外檐）→ 新增 E 向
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
await new Promise((r) => setTimeout(r, 3400))

const stat = () =>
  p.evaluate(() => {
    const { scene } = window.__aca
    const dirs = []
    scene.traverse((o) => {
      if (o.name?.startsWith('step.') && o.type === 'Group') dirs.push(o.name.slice(5))
    })
    return dirs.sort().join(',') || '无'
  })

/** 柱位 ID → 画布内像素坐标（取柱身 1/3 高处） */
const screenOf = (id) =>
  p.evaluate((id) => {
    const { camera, scene } = window.__aca
    const o = scene.getObjectByName(`pillar.${id}`)
    if (!o) return null
    const V = o.position.constructor
    const wp = o.getWorldPosition(new V())
    wp.y += 1.4
    const v = wp.project(camera)
    const r = document.querySelector('canvas').getBoundingClientRect()
    return {
      x: r.left + (v.x * 0.5 + 0.5) * r.width,
      y: r.top + (-v.y * 0.5 + 0.5) * r.height,
    }
  }, id)

const click = async (id) => {
  const s = await screenOf(id)
  if (!s) throw new Error(`找不到柱位 ${id}`)
  await p.mouse.click(s.x, s.y)
  await new Promise((r) => setTimeout(r, 700))
}

const tip = () => p.evaluate(() => document.querySelector('.pick-tip')?.textContent?.trim() ?? '')

console.log('初始'.padEnd(20), await stat())

await click('0/0')
console.log('点 0/0'.padEnd(20), await stat(), '|', await tip())
await click('1/0')
console.log('再点 1/0'.padEnd(20), await stat(), '|', await tip())

await click('0/0')
await click('1/0')
console.log('同样两根再点'.padEnd(20), await stat(), '|', await tip())

await click('1/1')
await click('2/1')
console.log('内檐 1/1+2/1'.padEnd(20), await stat(), '|', await tip())

await click('3/1')
await click('3/2')
console.log('东面 3/1+3/2'.padEnd(20), await stat(), '|', await tip())

// 选中高亮 + 提示态截图（拉一个能看见台明外沿的低角度）
await click('0/0')
const marks = await p.evaluate(() => {
  window.__aca.scene.updateMatrixWorld(true)
  const out = []
  window.__aca.scene.traverse((o) => {
    if (o.name?.startsWith('mark.')) out.push(o.name)
  })
  return out.join(',') || '无'
})
console.log('高亮态'.padEnd(20), await tip(), '| 高亮网格', marks)
await p.evaluate(() => {
  document.querySelector('aside.side').style.display = 'none'
  const { camera, controls } = window.__aca
  controls.target.set(0, 1.8, 0)
  camera.position.set(12, 6, -14.5)
  camera.lookAt(controls.target)
  controls.update?.()
})
await new Promise((r) => setTimeout(r, 500))
await p.screenshot({ path: 'docs/render-step-pick.png' })

/** 面板滑块（React 受控组件要走原型 setter） */
const setRange = (label, value) =>
  p.evaluate((label, value) => {
    const row = [...document.querySelectorAll('.param-group .row')].find(
      (r) => r.querySelector('.k')?.textContent?.trim() === label,
    )
    const el = row?.querySelector('input[type=range]')
    if (!el) return '未找到'
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(value))
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    return 'ok'
  }, label, value)

console.log('改 1 间'.padEnd(20), await setRange('面阔间数', 1))
await new Promise((r) => setTimeout(r, 900))
console.log('  越界裁剪后'.padEnd(20), await stat())
console.log('改回 3 间'.padEnd(20), await setRange('面阔间数', 3))
await new Promise((r) => setTimeout(r, 900))
console.log('  恢复'.padEnd(20), await stat())

await b.close()
