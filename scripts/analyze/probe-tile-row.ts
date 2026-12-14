import { normalizeBData, DEFAULT_BDATA } from '../../src/core/spec/bdata'
import { getGridData, getTileDim } from '../../src/core/spec/tile'
import { buildTileFaces, buildTileMesh, buildTilePieces, tileWidthReal } from '../../src/core/spec/tile-array'
import { getRafterData } from '../../src/core/spec/rafter'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { resolveDougong } from '../../src/core/spec/dougong'

const b = normalizeBData({ ...DEFAULT_BDATA, roof_style: 1 })
const pts = getPurlinPos(b)
const raft = getRafterData(b, pts)
const rp = resolveDougong(b).extend > 1e-9 ? pts.slice(1) : pts
const grids = getGridData(b, raft, rp, getTileDim(b))
const dim = getTileDim(b)
const meshes = grids.map((g) => buildTileMesh(g))
const wReal = tileWidthReal(meshes[0])
console.log('wReal', wReal, 'eaveTileWidth', dim.eaveTileWidth, 'cols', meshes[0].cols, 'rows', meshes[0].rows)

grids.forEach((g, gi) => {
  const mesh = meshes[gi]
  const fs = buildTileFaces(mesh, g.flipNormal)
  const faceCols = mesh.cols - 1
  const pieces = buildTilePieces(fs, mesh.cols, dim, wReal, g.flipNormal, g.isSimple)
  // 檐口行（row 0）与倒数第二行，按列排列
  for (const row of [0, 1, 2, g.tileRows - 2, g.tileRows - 3]) {
    const of = pieces.filter((p) => {
      const f = fs.find((ff) => Math.abs(ff.center[0] - (p.position[0])) < 10)
      return true
    })
    void of
    const line = fs
      .filter((f) => f.row === row)
      .sort((a, c) => a.col - c.col)
      .map((f) => {
        const pc = pieces.find((p) => {
          const dx = p.position[0] - f.center[0]
          const dy = p.position[1] - f.center[1]
          const dz = p.position[2] - f.center[2]
          return Math.hypot(dx, dy, dz) < dim.tileLength
        })
        return `${f.col}:${pc ? pc.kind[0] : '-'}`
      })
    console.log(`[${g.direction}] row${row} (${faceCols} 面):`, line.join(' '))
  }
})
