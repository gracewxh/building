import { normalizeBData, DEFAULT_BDATA } from '../../src/core/spec/bdata'
import { getGridData, getTileDim } from '../../src/core/spec/tile'
import { buildTileFaces, buildTileMesh, tileWidthReal } from '../../src/core/spec/tile-array'
import type { TileKind } from '../../src/core/spec/tile-array'
import { getRafterData } from '../../src/core/spec/rafter'
import { getPurlinPos } from '../../src/core/spec/purlin'
import { resolveDougong } from '../../src/core/spec/dougong'

const rs = Number(process.argv[2] ?? 1)
const b = normalizeBData({ ...DEFAULT_BDATA, roof_style: rs })
const pts = getPurlinPos(b)
const raft = getRafterData(b, pts)
const rp = resolveDougong(b).extend > 1e-9 ? pts.slice(1) : pts
const grids = getGridData(b, raft, rp, getTileDim(b))
const dim = getTileDim(b)
const meshes = grids.map((g) => buildTileMesh(g))
const wReal = tileWidthReal(meshes[0])
console.log(`rs=${rs} wReal=${wReal.toFixed(3)}`)

grids.forEach((g, gi) => {
  const mesh = meshes[gi]
  const faceCols = mesh.cols - 1
  // 复刻 buildTilePieces 的判定，但保留 row/col
  const kinds = new Map<string, TileKind | null>()
  for (let j = 0; j < mesh.rows - 1; j++) {
    for (let i = 0; i < faceCols; i++) {
      const index = j * faceCols + i
      const eaveRow = index < faceCols
      const isLastCol = i === faceCols - 1
      let k: TileKind | null
      if (eaveRow) k = i % 2 === 0 ? 'drip' : 'eave'
      else if (i % 2 === 0) k = !isLastCol || g.isSimple ? 'flat' : null
      else k = 'circular'
      kinds.set(`${j},${i}`, k)
    }
  }
  void buildTileFaces
  for (const j of [0, 1, 2, 3, mesh.rows - 3, mesh.rows - 2]) {
    const line: string[] = []
    for (let i = 0; i < faceCols; i++) line.push(String(i).padStart(2) + ':' + (kinds.get(`${j},${i}`) ?? '·').slice(0, 1))
    console.log(`[${g.direction}] row${j}: ${line.join(' ')}`)
  }
})
