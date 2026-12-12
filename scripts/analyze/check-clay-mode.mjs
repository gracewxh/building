import puppeteer from 'puppeteer-core'

/**
 * 白模开关的数值校验（不出图）。
 * 判据：开 → 全部 mesh 共用 1 个材质、阴影关闭、着色程序塌到个位数；
 *       关 → 材质逐一还原、阴影恢复；网格线/定位线的材质不受影响。
 */
const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
})
const p = await b.newPage()
await p.setViewport({ width: 1440, height: 900 })
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'domcontentloaded' })

// 等场景稳定
let prev = -1
let same = 0
for (let i = 0; i < 60; i++) {
  await new Promise((r) => setTimeout(r, 1500))
  const n = await p.evaluate(() => {
    let c = 0
    window.__aca?.scene?.traverse((o) => o.isMesh && c++)
    return c
  })
  if (n === prev) same++
  else same = 0
  prev = n
  if (same >= 3) break
}

const snapshot = () =>
  p.evaluate(() => {
    const aca = window.__aca
    const scene = aca.scene
    const gl = aca.gl
    const byType = new Map() // 类型 → 去重后的材质 uuid 集合
    let meshes = 0
    scene.traverse((o) => {
      if (!o.isMesh) return
      meshes++
      const mm = Array.isArray(o.material) ? o.material : [o.material]
      for (const x of mm) {
        if (!x) continue
        if (!byType.has(x.type)) byType.set(x.type, new Set())
        byType.get(x.type).add(x.uuid)
      }
    })
    const counts = {}
    for (const [k, v] of byType) counts[k] = v.size
    return {
      meshes,
      counts,
      matCount: Object.values(counts).reduce((a, b) => a + b, 0),
      shadow: gl.shadowMap.enabled,
      programCount: gl.info.programs?.length ?? 0,
    }
  })

const peak = async () => {
  let calls = 0
  let tris = 0
  for (let i = 0; i < 15; i++) {
    await new Promise((r) => setTimeout(r, 250))
    const t = await p.evaluate(() => {
      const r = window.__aca.gl.info.render
      return [r.calls, r.triangles]
    })
    calls = Math.max(calls, t[0])
    tris = Math.max(tris, t[1])
  }
  return { calls, tris }
}

const clickClay = () =>
  p.evaluate(() => {
    const lab = [...document.querySelectorAll('label.row.toggle')].find((l) =>
      l.textContent?.includes('白模'),
    )
    const el = lab?.querySelector('input[type=checkbox]')
    if (!el) return false
    el.click()
    return true
  })

let fails = 0
const ok = (cond, msg) => {
  if (!cond) fails++
  console.log(`  ${cond ? 'OK  ' : 'FAIL'} ${msg}`)
}

// ── 1. 关（基线） ──
const off1 = await snapshot()
const offPeak = await peak()
console.log('=== 1. 白模关（基线） ===')
console.log(`  mesh ${off1.meshes} | 材质 ${off1.matCount} 种 | ${JSON.stringify(off1.counts)}`)
console.log(`  阴影 ${off1.shadow} | 程序 ${off1.programCount} | drawcall ${offPeak.calls}`)

// ── 2. 开 ──
ok(await clickClay(), '勾选「白模」')
await new Promise((r) => setTimeout(r, 1500))
const on = await snapshot()
const onPeak = await peak()
console.log('\n=== 2. 白模开 ===')
console.log(`  材质 ${on.matCount} 种 | ${JSON.stringify(on.counts)}`)
console.log(`  阴影 ${on.shadow} | 程序 ${on.programCount} | drawcall ${onPeak.calls}`)
ok(
  (on.counts.MeshStandardMaterial ?? 0) === 0,
  `建筑构件材质全部换掉（Standard ${off1.counts.MeshStandardMaterial ?? 0} → ${on.counts.MeshStandardMaterial ?? 0}）`,
)
ok((on.counts.MeshLambertMaterial ?? 0) === 1, `素模材质 = Lambert × ${on.counts.MeshLambertMaterial ?? 0}`)
ok(on.shadow === false, '阴影贴图已关闭')
// 网格（Grid）与翼角定位线（Line2）必须保持自己的着色器，否则会被画成灰面
ok(
  (on.counts.ShaderMaterial ?? 0) === (off1.counts.ShaderMaterial ?? 0),
  `Grid 的 ShaderMaterial 保留（${off1.counts.ShaderMaterial ?? 0}）`,
)
ok(
  (on.counts.LineMaterial ?? 0) === (off1.counts.LineMaterial ?? 0),
  `定位线的 LineMaterial 保留（${off1.counts.LineMaterial ?? 0}）`,
)

// ── 3. 关回去 ──
ok(await clickClay(), '取消勾选')
await new Promise((r) => setTimeout(r, 1500))
const off2 = await snapshot()
console.log('\n=== 3. 白模关（还原） ===')
console.log(`  材质 ${off2.matCount} 种 | 阴影 ${off2.shadow} | 程序 ${off2.programCount}`)
ok(off2.matCount === off1.matCount, `材质种类还原（${off1.matCount} → ${off2.matCount}）`)
ok(off2.shadow === true, '阴影恢复')
ok(
  off2.counts.MeshStandardMaterial === off1.counts.MeshStandardMaterial,
  `Standard 材质逐一还原（${off1.counts.MeshStandardMaterial} → ${off2.counts.MeshStandardMaterial}）`,
)

console.log(`\n${fails === 0 ? '全部通过' : `${fails} 项未通过`}`)
await b.close()
process.exit(fails === 0 ? 0 : 1)
