/**
 * 真机诊断片段（不依赖项目脚本，直接粘贴到浏览器 Console）
 *
 * 用法：
 *   1. 用 Edge/Chrome 打开页面（`npm run dev` 后的 127.0.0.1:5178 或生产地址）
 *   2. F12 → Console → 整段粘贴回车
 *   3. 约 8 秒后自动输出一张表
 *
 * 它会跑三组采样（各 1.5~3 秒）：
 *   · 静止      —— 基准
 *   · 自动旋转  —— 你说的「转视角卡」
 *   · 旋转+关阴影 —— 隔离阴影的贡献
 *
 * 看什么：
 *   · p50 / p95 帧耗时（ms）：16.7 以下=60fps 流畅，33=30fps，50+=明显卡
 *   · avgCalls：平均 draw call（本项目应为 ~566）
 *   · maxCalls 明显高于 avgCalls：说明有视锥剔除导致的对象进出
 *   · 「旋转+关阴影」比「旋转」快很多 → 瓶颈在阴影 pass
 *   · dpr：如果是 2（Retina/高分屏），像素数是 1 的 4 倍，是最容易被忽略的一项
 */
;(async () => {
  const aca = window.__aca
  if (!aca) {
    console.error('找不到 window.__aca —— 确认页面已加载完成（场景可见）')
    return
  }
  const { gl, controls } = aca

  const sample = (label, ms) =>
    new Promise((done) => {
      const gaps = []
      let callsSum = 0
      let callsMax = 0
      let trisMax = 0
      let n = 0
      const t0 = performance.now()
      let last = t0
      const tick = () => {
        const now = performance.now()
        gaps.push(now - last)
        last = now
        const c = gl.info.render.calls
        callsSum += c
        callsMax = Math.max(callsMax, c)
        trisMax = Math.max(trisMax, gl.info.render.triangles)
        n++
        if (now - t0 < ms) requestAnimationFrame(tick)
        else {
          gaps.sort((a, b) => a - b)
          done({
            场景: label,
            帧数: gaps.length,
            帧耗时p50: +gaps[gaps.length >> 1].toFixed(1),
            帧耗时p95: +gaps[Math.floor(gaps.length * 0.95)].toFixed(1),
            avgCalls: Math.round(callsSum / n),
            maxCalls: callsMax,
            三角形: trisMax,
          })
        }
      }
      requestAnimationFrame(tick)
    })

  const env = {
    dpr: window.devicePixelRatio,
    画布: [gl.domElement.width, gl.domElement.height].join('×'),
    阴影: gl.shadowMap.enabled,
    阴影自动更新: gl.shadowMap.autoUpdate,
    阴影类型: gl.shadowMap.type,
    色调映射: gl.toneMapping,
    programs: gl.info.programs?.length ?? -1,
    geometries: gl.info.memory.geometries,
    textures: gl.info.memory.textures,
  }
  console.log('环境', env)

  const rows = []
  rows.push(await sample('静止', 1500))

  const hadAuto = controls ? controls.autoRotate : undefined
  if (controls) {
    controls.autoRotate = true
    controls.autoRotateSpeed = 4
  }
  rows.push(await sample('旋转', 3000))

  // 隔离阴影
  const hadShadow = gl.shadowMap.enabled
  gl.shadowMap.enabled = false
  rows.push(await sample('旋转 + 关阴影', 3000))
  gl.shadowMap.enabled = hadShadow
  gl.shadowMap.needsUpdate = true

  if (controls && hadAuto !== undefined) controls.autoRotate = hadAuto

  console.table(rows)
  const idle = rows[0]['帧耗时p50']
  const rot = rows[1]['帧耗时p50']
  const noshadow = rows[2]['帧耗时p50']
  console.log(
    `旋转比静止慢 ${(((rot - idle) / idle) * 100).toFixed(0)}% | 关阴影后 ${noshadow} ms（再降 ${(((rot - noshadow) / rot) * 100).toFixed(0)}%）`,
  )
  console.log(
    rot > 33
      ? '→ 旋转时低于 30fps。若「关阴影」明显更快，瓶颈在阴影 pass；否则看 dpr 与 draw call'
      : '→ 旋转时 >= 30fps，若手感仍差可能是偶发 stutter（shader 编译 / 纹理上传）',
  )
})()
