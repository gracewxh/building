import puppeteer from 'puppeteer-core'

/**
 * 渲染性能探针（纯数值，不出图）。
 * 等「mesh 数量连续 3 次采样不变」后取样，避免量到资产还没加载完的中间态。
 */
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
})
const p = await b.newPage()
await p.setViewport({ width: 1440, height: 900 })
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'domcontentloaded' })

const sample = () =>
  p.evaluate(() => {
    const aca = window.__aca
    if (!aca) return null
    const gl = aca.gl
    const scene = aca.scene
    let meshes = 0
    let instanced = 0
    let instTotal = 0
    const geos = new Map()
    const mats = new Map()
    let cast = 0
    scene.traverse((o) => {
      if (!o.isMesh) return
      meshes++
      if (o.isInstancedMesh) {
        instanced++
        instTotal += o.count
      }
      if (o.castShadow) cast++
      if (o.geometry) geos.set(o.geometry.uuid, 1)
      const mm = Array.isArray(o.material) ? o.material : [o.material]
      for (const x of mm) if (x) mats.set(x.uuid, 1)
    })
    const r = gl.info.render
    return {
      meshes,
      instanced,
      instTotal,
      cast,
      geo: geos.size,
      mat: mats.size,
      calls: r.calls,
      tris: r.triangles,
      tex: gl.info.memory.textures,
      prog: gl.info.programs?.length ?? 0,
      dpr: gl.getPixelRatio(),
      size: [gl.domElement.width, gl.domElement.height],
    }
  })

// 等稳定
let prev = null
let stable = 0
for (let i = 0; i < 40; i++) {
  await new Promise((r) => setTimeout(r, 1500))
  const s = await sample()
  if (s && prev && s.meshes === prev.meshes && s.tris === prev.tris) stable++
  else stable = 0
  prev = s
  if (stable >= 3) break
}

const s = prev
// gl.info.render 在每帧开头清零，随机时刻读到的可能是半帧 → 多次采样取最大
let maxCalls = 0
let maxTris = 0
for (let i = 0; i < 20; i++) {
  await new Promise((r) => setTimeout(r, 250))
  const t = await p.evaluate(() => {
    const r = window.__aca.gl.info.render
    return [r.calls, r.triangles]
  })
  maxCalls = Math.max(maxCalls, t[0])
  maxTris = Math.max(maxTris, t[1])
}
console.log(
  `meshes ${s.meshes} | instanced ${s.instanced}（实例 ${s.instTotal}）| castShadow ${s.cast}`,
)
console.log(`唯一几何 ${s.geo} | 唯一材质 ${s.mat} | 纹理 ${s.tex} | 程序 ${s.prog}`)
console.log(`dpr ${s.dpr} | 画布 ${s.size.join('x')}`)
console.log(`>>> drawcall ${maxCalls} | 三角形 ${maxTris.toLocaleString()}（20 次采样取最大）`)

// 前缀明细（按 drawcall 估）
const detail = await p.evaluate(() => {
  const groups = {}
  window.__aca.scene.traverse((o) => {
    if (!o.isMesh) return
    const k = (o.name || '(anon)').split('.')[0]
    const g = (groups[k] = groups[k] || { n: 0, tris: 0 })
    g.n++
    const pos = o.geometry?.attributes?.position
    if (!pos) return
    const cnt = o.geometry.index ? o.geometry.index.count : pos.count
    g.tris += (cnt / 3) * (o.isInstancedMesh ? o.count : 1)
  })
  return Object.entries(groups)
    .sort((a, b) => b[1].n - a[1].n)
    .slice(0, 10)
    .map(([k, v]) => [k, v.n, Math.round(v.tris)])
})
console.log('\n前缀              mesh    三角形')
for (const [k, n, t] of detail) {
  console.log(String(k).padEnd(17), String(n).padStart(5), String(t).padStart(9))
}
await b.close()
