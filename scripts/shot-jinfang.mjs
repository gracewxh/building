/**
 * 金枋（jinfang.*）探针 / 取证
 *
 * SAMPLE=<示例名>  切换样例（第一个 select）
 * MODE=probe       只打印件数与位置（默认）
 * MODE=iso         隔离渲染：只留 jinfang.*
 * CAM / TGT / FOV / OUT  自定义相机
 */
import puppeteer from 'puppeteer-core'

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 1000 },
})
const p = await b.newPage()
p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'domcontentloaded' })
await new Promise((r) => setTimeout(r, 9000))

if (process.env.SAMPLE) {
  const ok = await p.evaluate((name) => {
    const rows = [...document.querySelectorAll('select')]
    for (const el of rows) {
      const opt = [...el.options].find((o) => o.textContent.trim() === name)
      if (!opt) continue
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, opt.value)
      el.dispatchEvent(new Event('change', { bubbles: true }))
      return true
    }
    return false
  }, process.env.SAMPLE)
  console.log('sample', process.env.SAMPLE, ok)
  await new Promise((r) => setTimeout(r, 4000))
}

const info = await p.evaluate(() => {
  const { scene } = window.__aca
  scene.updateMatrixWorld(true)
  const out = []
  scene.traverse((o) => {
    if (!o.name || !o.name.startsWith('jinfang.')) return
    const mats = new Set()
    o.traverse((c) => {
      const ms = c.material ? (Array.isArray(c.material) ? c.material : [c.material]) : []
      for (const m of ms) if (m) mats.add(m.name)
    })
    out.push({
      name: o.name,
      pos: o.position.toArray().map((v) => +v.toFixed(3)),
      scale: o.scale.toArray().map((v) => +v.toFixed(3)),
      mats: [...mats],
      children: o.children.length,
    })
  })
  let meshes = 0
  scene.traverse((o) => { if (o.isMesh) meshes++ })
  return { n: out.length, meshes, sample: out.slice(0, 6), names: out.map((x) => x.name) }
})
console.log('jinfang 对象', info.n, ' 场景 mesh', info.meshes)
console.log(JSON.stringify(info.sample, null, 1))

// 包围盒（世界坐标，jinfang.* 子树）
const box = await p.evaluate(() => {
  const { scene } = window.__aca
  const V = scene.position.constructor
  const v = new V()
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]
  scene.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return
    let n = o, hit = false
    while (n) { if (n.name && n.name.startsWith('jinfang.')) { hit = true; break } n = n.parent }
    if (!hit) return
    const pos = o.geometry.attributes.position
    for (let i = 0; i < pos.count; i++) {
      v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(o.matrixWorld)
      mn = [Math.min(mn[0], v.x), Math.min(mn[1], v.y), Math.min(mn[2], v.z)]
      mx = [Math.max(mx[0], v.x), Math.max(mx[1], v.y), Math.max(mx[2], v.z)]
    }
  })
  return { mn, mx }
})
console.log('bbox', JSON.stringify(box))

if (process.env.MODE === 'iso' || process.env.MODE === 'shot') {
  const kept =
    process.env.MODE === 'iso'
      ? await p.evaluate(() => {
          const { scene } = window.__aca
          let kept = 0
          scene.traverse((o) => {
            if (!o.isMesh) return
            let n = o, hit = false
            while (n) { if (n.name && (n.name.startsWith('jinfang.') || n.name.startsWith('zhuzi') || n.name.startsWith('pillar'))) { hit = true; break } n = n.parent }
            if (hit) kept++
            else o.visible = false
          })
          return kept
        })
      : -1
  console.log('isolate kept', kept)
  const c = [(box.mn[0] + box.mx[0]) / 2, (box.mn[1] + box.mx[1]) / 2, (box.mn[2] + box.mx[2]) / 2]
  const cam = process.env.CAM ? JSON.parse(process.env.CAM) : [c[0] + 6, c[1] + 1.2, c[2] + 6]
  const tgt = process.env.TGT ? JSON.parse(process.env.TGT) : c
  await p.evaluate(([pos, tgt, fov]) => {
    const { camera, controls } = window.__aca
    camera.fov = fov; camera.updateProjectionMatrix(); camera.position.set(...pos)
    controls.target.set(...tgt); camera.lookAt(...tgt); controls.update?.()
  }, [cam, tgt, Number(process.env.FOV || 45)])
  await new Promise((r) => setTimeout(r, 1200))
  await p.screenshot({ path: process.env.OUT || 'docs/render-jinfang.png', clip: { x: 0, y: 58, width: 1000, height: 900 } })
  console.log('->', process.env.OUT)
}

await b.close()
