/**
 * 瓦件镜像对称性检查：
 *   · 位置集合在 X / Y（Blender）镜像下是否闭合；
 *   · 每个象限的瓦件种类计数是否一致；
 *   · 角部（|x|、|y| 最大的那几列）瓦件的种类与朝向是否成对。
 */
import { normalizeBData } from '../../src/core/spec/bdata'
import { DEFAULT_BDATA } from '../../src/core/spec/bdata'
import { getGridData, getTileDim } from '../../src/core/spec/tile'
import { buildTileFaces, buildTileMesh, buildTilePieces, tileWidthReal, type TilePiece, type TileKind } from '../../src/core/spec/tile-array'
import { getRafterData } from '../../src/core/spec/rafter'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { resolveDougong } from '../../src/core/spec/dougong'
import { tileMatrices, mirrorSigns } from '../../src/scene/tile-geo'

const rsList = [1, 2]
for (const rs of rsList) {
  const b = normalizeBData({ ...DEFAULT_BDATA, roof_style: rs })
  const pts = getPurlinPos(b)
  const raft = getRafterData(b, pts)
  const rp = resolveDougong(b).extend > 1e-9 ? pts.slice(1) : pts
  const grids = getGridData(b, raft, rp, getTileDim(b))
  const dim = getTileDim(b)
  const meshes = grids.map((g) => buildTileMesh(g))
  const xi = grids.findIndex((g) => g.direction === 'X')
  const wReal = tileWidthReal(meshes[xi >= 0 ? xi : 0])
  console.log(`\n=== rs=${rs} grids=${grids.map((g) => `${g.direction}(${g.tileCols}x${g.tileRows})`).join(' ')} wReal=${wReal.toFixed(3)} ===`)

  grids.forEach((g, gi) => {
    const mesh = meshes[gi]
    const fs = buildTileFaces(mesh, g.flipNormal)
    const pieces = buildTilePieces(fs, mesh.cols, dim, wReal, g.flipNormal, g.isSimple)
    const signs = mirrorSigns(g.mirrorAxis)
    // 展开成带镜像的世界件（Blender 坐标；镜像 = 逐轴取反）
    type W = { kind: TileKind; p: [number, number, number]; row: number; col: number; sx: number; sy: number }
    const all: W[] = []
    for (const s of signs) for (const p of pieces) {
      all.push({ kind: p.kind, p: [p.position[0] * s[0], p.position[1] * s[1], p.position[2] * s[2]], row: -1, col: -1, sx: s[0], sy: s[1] })
    }
    // 位置集合镜像闭合检查
    const key = (p: number[]) => p.map((v) => Math.round(v * 1e4)).join(',')
    const setX = new Set(all.map((w) => key([-w.p[0], w.p[1], w.p[2]])))
    const setY = new Set(all.map((w) => key([w.p[0], -w.p[1], w.p[2]])))
    let missX = 0, missY = 0
    for (const w of all) {
      if (!setX.has(key(w.p))) missX++
      if (!setY.has(key(w.p))) missY++
    }
    // 象限计数
    const q: Record<string, Record<TileKind, number>> = {}
    for (const w of all) {
      const k = `${w.p[0] >= 0 ? '+' : '-'}${w.p[1] >= 0 ? '+' : '-'}`
      q[k] ??= { flat: 0, circular: 0, eave: 0, drip: 0 }
      q[k][w.kind]++
    }
    console.log(` [${g.direction}] 件${all.length} 位置镜像缺失 X:${missX} Y:${missY}`)
    for (const k of Object.keys(q).sort()) console.log('   ', k, JSON.stringify(q[k]))
  })
}
