/**
 * 仔角梁特写（docs/47）：按场景里 name='jl.extrude' 的世界包围盒摆相机。
 * 环境变量：OUT / CAM / FOV / DIST / MODE=jl|all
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

/** 选样例：顶栏的「建筑样例」下拉（combo 预设也行） */
const setSel = (i, v) =>
  p.evaluate(([i, v]) => {
    const s = document.querySelectorAll('select')[i]
    if (!s) return 'no-select'
    const opt = [...s.options].find((o) => o.textContent.trim() === String(v))
    if (!opt) return 'no-opt:' + [...s.options].map((o) => o.textContent.trim()).join('|')
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, opt.value)
    s.dispatchEvent(new Event('change', { bubbles: true }))
    return opt.value
  }, [i, v])
if (process.env.SAMPLE) {
  console.log('sample', await setSel(Number(process.env.SEL || 0), process.env.SAMPLE))
  await new Promise((r) => setTimeout(r, 3000))
}

// 场景内部信息：件数、材质槽、分组三角形数
const info = await p.evaluate(() => {
  const { scene } = window.__aca
  const out = { count: 0, groups: [], box: null }
  const box = new (window.__aca.scene.constructor === Object ? Object : Object)()
  let mn = null
  scene.traverse((o) => {
    if (o.name !== 'jl.extrude') return
    out.count++
    if (!out.groups.length && o.geometry) {
      out.groups = (o.geometry.groups || []).map((g) => ({ start: g.start, count: g.count, mat: g.materialIndex }))
      const mats = Array.isArray(o.material) ? o.material : [o.material]
      out.mats = mats.map((m) => m?.name)
      out.uv = o.geometry.getAttribute('uv') ? o.geometry.getAttribute('uv').count : 0
      out.tris = o.geometry.index ? o.geometry.index.count / 3 : 0
    }
    o.geometry.computeBoundingBox()
    // 几何已烘到 ACA 世界坐标，网格只带上层 group 的平移/缩放 —— 用 matrixWorld 变换后才是 three 世界
    const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)
    // 只用第一个实例定位（其余角度用 CAM 手调）
    if (!mn) {
      mn = { min: [bb.min.x, bb.min.y, bb.min.z], max: [bb.max.x, bb.max.y, bb.max.z] }
    }
  })
  out.box = mn
  return out
})
console.log('jl', JSON.stringify(info))

// 隔离：只留第一根仔角梁（MODE=jl）。自顶向下：先把 scene 顶层全部隐藏（灯光/相机除外），
// 然后沿 jl 的祖先链逐级只打开路径上的那一个孩子 —— 否则顶层一打开整棵树又回来了。
if (process.env.MODE === 'jl') {
  const kept = await p.evaluate(() => {
    const { scene } = window.__aca
    const arr = []
    scene.traverse((o) => {
      if (o.name === 'jl.extrude') arr.push(o)
    })
    if (!arr.length) return 0
    scene.updateMatrixWorld(true)
    scene.children.forEach((c) => {
      if (!c.isLight && !c.isCamera) c.visible = false
    })
    let n = arr[0]
    while (n) {
      n.visible = true
      if (n.parent) {
        for (const s of n.parent.children) if (s !== n && !s.isLight) s.visible = false
      }
      n = n.parent
    }
    return 1
  })
  console.log('isolate', kept)
}

const cam = process.env.CAM ? JSON.parse(process.env.CAM) : null
let pos = cam
let tgt = process.env.TGT ? JSON.parse(process.env.TGT) : null
if (!pos && info.box) {
  const [x0, y0, z0] = info.box.min
  const [x1, y1, z1] = info.box.max
  const c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]
  const r = Math.max(x1 - x0, y1 - y0, z1 - z0)
  const d = Number(process.env.DIST || 3.0) * r
  tgt = tgt || c
  // 沿角部向外的水平方向退开，并压低到梁底以下（看底面转角龙）
  const h = Math.hypot(c[0], c[2]) || 1
  const ox = c[0] / h
  const oz = c[2] / h
  const down = Number(process.env.DOWN || 0.75)
  const out = Number(process.env.OUT_K || 0.45)
  pos = [c[0] + ox * d * out, c[1] - d * down, c[2] + oz * d * out]
}
await p.evaluate(([pos, tgt, fov]) => {
  const { camera, controls } = window.__aca
  camera.fov = fov
  camera.updateProjectionMatrix()
  camera.position.set(...pos)
  controls.target.set(...tgt)
  camera.lookAt(...tgt)
  controls.update?.()
}, [pos, tgt, Number(process.env.FOV || 26)])
await new Promise((r) => setTimeout(r, 1200))
const out = process.env.OUT || 'docs/render-jl-detail.png'
await p.screenshot({ path: out, clip: { x: 0, y: 58, width: 1000, height: 900 } })
console.log('->', out)
await b.close()
