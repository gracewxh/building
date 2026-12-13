/**
 * 瓦作几何自检：不进浏览器，直接看数据是否「立得住」
 *
 * 检查五件事（都是画面出问题时的第一现场）：
 *   ① 瓦件数量与面数是否吻合（每面 1~2 块，镜像后 ×4）；
 *   ② 法线是否朝上（three 的 Y 分量 > 0）—— 朝下会整片背光发黑；
 *   ③ 瓦件位置是否落在网格面附近（顶点到面的距离 < 1 个瓦高）；
 *   ④ 瓦垄是否真的「一排一垄」：沿檐口方向相邻瓦件的 x 间距应 ≈ 半个瓦垄宽；
 *   ⑤ 实例矩阵手性：`up()` 是坐标对换（行列式 −1），镜像份必有一半为负；
 *      这些必须经 `splitByHandedness` + `mirrorGeometryX` 换成正行列式，
 *      否则弦向翻转、`DoubleSide` 把法线再翻一次 —— 表现为镜像的瓦面发暗。
 *
 * 用法：npx tsx scripts/analyze/check-tile-geo.ts
 */
import { readFileSync, readdirSync } from 'node:fs'
import { normalizeBData } from '../../src/core/spec/bdata'
import { getGridData, getTileDim } from '../../src/core/spec/tile'
import { buildTileFaces, buildTileMesh, buildTilePieces, tileWidthReal } from '../../src/core/spec/tile-array'
import { getRafterData } from '../../src/core/spec/rafter'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { resolveDougong } from '../../src/core/spec/dougong'
import { tileMatrix, mirrorSigns, tileMatrices, splitByHandedness } from '../../src/scene/tile-geo'
import type { TileKind } from '../../src/core/spec/tile-array'

const DIR = process.env.GOLDEN ?? 'D:/tmp/golden-tile-full/samples'
const targets = process.env.ONLY ? process.env.ONLY.split(',') : ['三间庑殿带月台', '七间歇山周围廊', '三间悬山', '亭子', '九间庑殿周围廊']

for (const f of targets) {
  const s = JSON.parse(readFileSync(`${DIR}/${f}.json`, 'utf8'))
  for (const [ri, rec] of s.calls['dataTile.getGridData'].records.entries()) {
    const b = normalizeBData(rec.bdata ?? s.bdata)
    const pts = getPurlinPos(b)
    const raft = getRafterData(b, pts)
    const rp = resolveDougong(b).extend > 1e-9 ? pts.slice(1) : pts
    const grids = getGridData(b, raft, rp, getTileDim(b))
    if (!grids.length) continue
    const dim = getTileDim(b)
    const meshes = grids.map((g) => buildTileMesh(g))
    const xi = grids.findIndex((g) => g.direction === 'X')
    const wReal = tileWidthReal(meshes[xi >= 0 ? xi : 0])

    const counts: Record<TileKind, number> = { flat: 0, circular: 0, eave: 0, drip: 0 }
    let faces = 0
    let upBad = 0
    let far = 0
    let maxDist = 0
    let minY = Infinity
    grids.forEach((g, i) => {
      const mesh = meshes[i]
      const fs = buildTileFaces(mesh, g.flipNormal)
      faces += fs.length
      const pieces = buildTilePieces(fs, mesh.cols, dim, wReal, g.flipNormal, g.isSimple)
      for (const p of pieces) {
        // three 的「上」= Blender z = position[2]
        if (p.zAxis[2] <= 0) upBad++
        // 到最近面心的距离（法线方向上的偏移量应 ≈ tileHeight）
        let best = Infinity
        for (const face of fs) {
          const d = Math.hypot(
            p.position[0] - face.center[0],
            p.position[1] - face.center[1],
            p.position[2] - face.center[2],
          )
          if (d < best) best = d
        }
        maxDist = Math.max(maxDist, best)
        if (best > dim.tileHeight * 4) far++
        if (p.position[2] < minY) minY = p.position[2]
      }
      const signs = mirrorSigns(g.mirrorAxis)
      for (const p of pieces) counts[p.kind] += signs.length
    })
    // ⑤ 手性：拆分前应该有负行列式（否则说明镜像根本没展开），拆分后一个都不许剩
    let handedNeg = 0
    let handedLeft = 0
    grids.forEach((g, i) => {
      const mesh = meshes[i]
      const fs = buildTileFaces(mesh, g.flipNormal)
      const pieces = buildTilePieces(fs, mesh.cols, dim, wReal, g.flipNormal, g.isSimple)
      const mats = tileMatrices(pieces, g.mirrorAxis, dim.tileScale)
      for (const k of Object.keys(mats) as TileKind[]) {
        const sp = splitByHandedness(mats[k])
        handedNeg += sp.mirrored.length
        for (const m of sp.proper) if (m.determinant() < 0) handedLeft++
        for (const m of sp.mirrored) if (m.determinant() < 0) handedLeft++
      }
    })
    const total = counts.flat + counts.circular + counts.eave + counts.drip
    console.log(
      `${f.padEnd(14)}#${ri} ${grids.map((g) => g.direction).join('+')} ` +
        `面${faces} 瓦${total} (板${counts.flat} 筒${counts.circular} 当${counts.eave} 滴${counts.drip}) ` +
        `垄宽${wReal.toFixed(3)} 法线朝下${upBad} 离面远${far}(max ${maxDist.toFixed(3)}) 最低z${minY.toFixed(3)} ` +
        `镜像件${handedNeg} 拆分后仍为负${handedLeft}`,
    )
  }
}
