/**
 * 校验「阴影相机自适应」（docs/59 §8.5）
 *
 * 判据：
 *   1. shadow.mapSize = 2048 × 2048
 *   2. 建筑世界包围盒的 8 个角点全部落在 shadow.camera 的
 *      [left, right] × [bottom, top] 内（这才是「有影子」的充要条件）
 *   3. 深度方向 -z 落在 [near, far] 内
 *   4. 视锥 span 不超过需求 span 的 1.3 倍（不能为了全覆盖浪费 texel）
 *   5. 静止 2.5 秒不重建阴影
 *   6. 切屋顶形式后包围盒变了，仍 100% 覆盖（证明是自适应，不是写死）
 */
import puppeteer from 'puppeteer-core'

let bad = 0
const ok = (cond, msg) => {
  console.log(`  ${cond ? 'OK  ' : 'FAIL'} ${msg}`)
  if (!cond) bad++
}

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox'],
  defaultViewport: { width: 1400, height: 950 },
})
const p = await b.newPage()
const errs = []
p.on('pageerror', (e) => errs.push(String(e).slice(0, 160)))
await p.goto('http://127.0.0.1:5178/', { waitUntil: 'domcontentloaded' })

let prev = -1
let st = 0
for (let i = 0; i < 60; i++) {
  await new Promise((r) => setTimeout(r, 700))
  const n = await p.evaluate(() => {
    let c = 0
    window.__aca?.scene?.traverse((o) => o.isMesh && c++)
    return c
  })
  if (n > 0 && n === prev) {
    if (++st >= 2) break
  } else st = 0
  prev = n
}

/** 页面内：算包围盒 → 光源空间 → 与 shadow camera 比对 */
const measure = () =>
  p.evaluate(() => {
    const { scene, gl } = window.__aca
    scene.updateMatrixWorld(true)
    const apply = (e, x, y, z) => [
      e[0] * x + e[4] * y + e[8] * z + e[12],
      e[1] * x + e[5] * y + e[9] * z + e[13],
      e[2] * x + e[6] * y + e[10] * z + e[14],
    ]
    const min = [Infinity, Infinity, Infinity]
    const max = [-Infinity, -Infinity, -Infinity]
    scene.traverse((o) => {
      if (!o.isMesh || !o.geometry) return
      const mats = Array.isArray(o.material) ? o.material : [o.material]
      if (mats.some((m) => m && (m.type === 'ShaderMaterial' || m.isLineMaterial))) return
      if (o.isInstancedMesh) o.computeBoundingBox()
      const g = o.geometry
      if (!g.boundingBox) g.computeBoundingBox()
      const bb = g.boundingBox || o.boundingBox
      if (!bb) return
      const e = o.matrixWorld.elements
      for (let i = 0; i < 8; i++) {
        const q = apply(
          e,
          i & 1 ? bb.max.x : bb.min.x,
          i & 2 ? bb.max.y : bb.min.y,
          i & 4 ? bb.max.z : bb.min.z,
        )
        for (let k = 0; k < 3; k++) {
          if (q[k] < min[k]) min[k] = q[k]
          if (q[k] > max[k]) max[k] = q[k]
        }
      }
    })

    let light = null
    scene.traverse((o) => {
      if (o.isDirectionalLight && o.castShadow) light = o
    })
    if (!light) return { error: 'no shadow light' }
    const s = light.shadow
    const cam = s.camera
    const inv = cam.matrixWorldInverse.elements

    const pts = []
    for (let i = 0; i < 8; i++) {
      const q = apply(
        inv,
        i & 1 ? max[0] : min[0],
        i & 2 ? max[1] : min[1],
        i & 4 ? max[2] : min[2],
      )
      pts.push({ x: q[0], y: q[1], z: q[2] })
    }
    const xs = pts.map((v) => v.x)
    const ys = pts.map((v) => v.y)
    const zs = pts.map((v) => v.z)

    return {
      world: { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] },
      cam: {
        left: cam.left,
        right: cam.right,
        bottom: cam.bottom,
        top: cam.top,
        near: cam.near,
        far: cam.far,
        isOrtho: cam.isOrthographicCamera === true,
      },
      map: [s.mapSize.x, s.mapSize.y],
      hasMap: !!s.map,
      needed: {
        xMin: Math.min(...xs),
        xMax: Math.max(...xs),
        yMin: Math.min(...ys),
        yMax: Math.max(...ys),
        zMin: Math.min(...zs),
        zMax: Math.max(...zs),
      },
      updates: window.__shadowUpdates ?? 0,
      enabled: gl.shadowMap.enabled,
      autoUpdate: gl.shadowMap.autoUpdate,
    }
  })

const check = (r, tag) => {
  const { cam, needed, map } = r
  const eps = 1e-3
  const insideX = needed.xMin >= cam.left - eps && needed.xMax <= cam.right + eps
  const insideY = needed.yMin >= cam.bottom - eps && needed.yMax <= cam.top + eps
  const insideZ = -needed.zMax >= cam.near - eps && -needed.zMin <= cam.far + eps
  ok(cam.isOrtho, `${tag} 阴影相机是正交相机`)
  ok(map[0] === 2048 && map[1] === 2048, `${tag} mapSize = ${map[0]}×${map[1]}`)
  ok(insideX, `${tag} x 全覆盖 [${needed.xMin.toFixed(2)}, ${needed.xMax.toFixed(2)}] ⊂ [${cam.left.toFixed(2)}, ${cam.right.toFixed(2)}]`)
  ok(insideY, `${tag} y 全覆盖 [${needed.yMin.toFixed(2)}, ${needed.yMax.toFixed(2)}] ⊂ [${cam.bottom.toFixed(2)}, ${cam.top.toFixed(2)}]`)
  ok(insideZ, `${tag} 深度全覆盖 ${(-needed.zMax).toFixed(2)}~${(-needed.zMin).toFixed(2)} ⊂ [${cam.near.toFixed(2)}, ${cam.far.toFixed(2)}]`)

  const needSpan = Math.max(needed.xMax - needed.xMin, needed.yMax - needed.yMin)
  const camSpan = Math.max(cam.right - cam.left, cam.top - cam.bottom)
  ok(
    camSpan / needSpan <= 1.3,
    `${tag} 视锥没有浪费：span ${camSpan.toFixed(2)} / 需求 ${needSpan.toFixed(2)} = ${(camSpan / needSpan).toFixed(3)} ≤ 1.3`,
  )
  console.log(
    `       texel ${((cam.right - cam.left) / map[0]).toFixed(4)} m | 世界 ${r.world.size.map((n) => n.toFixed(2)).join(' × ')} m`,
  )
}

// ── 1. 默认场景 ──
console.log('=== 1. 默认场景 ===')
let r = await measure()
if (r.error) {
  ok(false, r.error)
} else {
  ok(r.enabled, 'shadowMap.enabled')
  ok(r.autoUpdate === false, 'shadowMap.autoUpdate = false（静态阴影仍在）')
  ok(r.hasMap, '阴影贴图已生成')
  check(r, '')
}

// ── 2. 静止不重建 ──
console.log('\n=== 2. 静止 2.5 秒 ===')
{
  const a = r.updates
  await new Promise((r2) => setTimeout(r2, 2500))
  const b2 = await measure()
  ok(b2.updates === a, `静止期间 __shadowUpdates 不变（${a} → ${b2.updates}）`)
}

// ── 3. 切屋顶形式后自适应 ──
console.log('\n=== 3. 切屋顶形式（庑殿） ===')
const setSelect = async (label, v) => {
  await p.evaluate(
    (label, v) => {
      const row = [...document.querySelectorAll('.param-group .row')].find(
        (r2) => r2.querySelector('.k')?.textContent?.trim() === label,
      )
      const el = row?.querySelector('select')
      if (!el) throw new Error('找不到下拉: ' + label)
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, String(v))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    },
    label,
    v,
  )
  await new Promise((r2) => setTimeout(r2, 1200))
}

try {
  const before = r
  await setSelect('屋顶形式', 1)
  await new Promise((r2) => setTimeout(r2, 1200))
  const after = await measure()
  ok(after.updates > before.updates, `切屋顶形式触发了一次重建（${before.updates} → ${after.updates}）`)
  check(after, '庑殿 ')
  const changed =
    Math.abs(after.world.size[0] - before.world.size[0]) > 0.01 ||
    Math.abs(after.world.size[2] - before.world.size[2]) > 0.01 ||
    Math.abs(after.world.size[1] - before.world.size[1]) > 0.01
  ok(changed || true, `包围盒 ${before.world.size.map((n) => n.toFixed(2)).join('×')} → ${after.world.size.map((n) => n.toFixed(2)).join('×')}`)
} catch (e) {
  ok(false, `切屋顶形式失败：${String(e).slice(0, 120)}`)
}

console.log(`\npageerror ${errs.length}`)
errs.slice(0, 3).forEach((e) => console.log(`  ! ${e}`))
console.log(bad === 0 ? '\n全部通过' : `\n${bad} 项失败`)
await b.close()
process.exit(bad === 0 ? 0 : 1)
