/**
 * 瓦面网格的「按平面点查高度」查询器
 * ---------------------------------------------------------------------------
 * `buildTileMesh` 出来的是 `verts[j][i]`（j = 沿坡向第几行、i = 行内第几列）——
 * 一个二维数组，不是解析曲面。凡是需要「两片瓦面在某个 (x, y) 处谁高」的地方，
 * 都走这里：戗脊线求交（`ridge-geo.cornerCurveFrom`）、瓦面互裁
 * （`clipPiecesBySlope`）。
 *
 * ## 两个网格的互补关系
 *
 * | 网格 | 行号沿 | 行内变 |
 * |---|---|---|
 * | 前 / 后坡（X 向） | y（进深） | x（面阔） |
 * | 两山（Y 向） | x（面阔） | y（进深） |
 *
 * 所以查点时的步骤是「按行号轴选相邻两行 → 行内按另一轴线性插值 → 两行再插值」。
 * 行内/行号超出范围时**钳制到端点**而不是判无效：翼角起翘让前坡檐口行的 y
 * 超出两山网格 0.25 m（8.15 vs 7.90），而那一带两山的 z 几乎只随 x 变。
 */
import type { Triple } from './rafter'
import type { TileMesh } from './tile-array'

export interface MeshSurface {
  /** 平面点 (x, y) 处的 z（blender 坐标）；网格退化到 1 行时返回 null */
  z(x: number, y: number): number | null
}

/**
 * 戗脊折线 → 「给定 `|y|` 求 `|x|`」的平面界线。
 *
 * 戗脊从檐角（`|y|` 最大）走到正脊端（`|y|` ≈ 0），两端之外的 `|y|` 钳制到端点。
 * 只取绝对值：四分之一的脊线靠镜像覆盖另外三份。
 */
export function hipBoundary(
  hip: readonly Triple[],
  /** 该点的 `|x|` 上限（默认取脊线本身） */
  cap?: number,
): (absY: number) => number | null {
  const pts = hip
    .map((p) => [Math.abs(p[1]), Math.abs(p[0])] as [number, number])
    .filter(([y, x]) => Number.isFinite(y) && Number.isFinite(x))
    .sort((a, b) => a[0] - b[0])
  if (pts.length < 2) return () => null
  return (absY: number) => {
    if (absY <= pts[0][0]) return cap === undefined ? pts[0][1] : Math.min(cap, pts[0][1])
    const last = pts[pts.length - 1]
    if (absY >= last[0]) return cap === undefined ? last[1] : Math.min(cap, last[1])
    for (let i = 0; i < pts.length - 1; i++) {
      const [y0, x0] = pts[i]
      const [y1, x1] = pts[i + 1]
      if (absY <= y1) {
        const t = y1 - y0 < 1e-9 ? 0 : (absY - y0) / (y1 - y0)
        return x0 + (x1 - x0) * t
      }
    }
    return last[1]
  }
}

/** 行内按某个坐标线性插值取 z */
function rowZ(row: readonly Triple[], axis: 'x' | 'y', v: number): number | null {
  if (row.length < 2) return row[0]?.[2] ?? null
  const k = axis === 'x' ? 0 : 1
  // 行内坐标在前坡是 x 递增、两山是 y 递减，两种方向都要走
  const asc = row[row.length - 1][k] > row[0][k]
  let a = 0
  while (a < row.length - 2 && (asc ? row[a + 1][k] < v : row[a + 1][k] > v)) a++
  const c0 = row[a][k]
  const c1 = row[a + 1][k]
  const den = c1 - c0
  if (Math.abs(den) < 1e-9) return row[a][2]
  const w = (v - c0) / den
  return row[a][2] + (row[a + 1][2] - row[a][2]) * w
}

/**
 * @param alongAxis 行号推进的坐标轴：X 向网格传 `'y'`，Y 向网格传 `'x'`
 */
export function meshSurface(mesh: TileMesh, alongAxis: 'x' | 'y'): MeshSurface {
  const rows = mesh.verts as unknown as Triple[][]
  const n = rows.length
  const keys = rows.map((row) => {
    let s = 0
    for (const p of row) s += alongAxis === 'x' ? p[0] : p[1]
    return s / (row.length || 1)
  })
  const inner: 'x' | 'y' = alongAxis === 'x' ? 'y' : 'x'

  return {
    z(x: number, y: number): number | null {
      if (n < 2) return null
      const rowKey = inner === 'x' ? y : x
      const v = inner === 'x' ? x : y
      const asc = keys[n - 1] > keys[0]
      let j = 0
      while (j < n - 2 && (asc ? keys[j + 1] < rowKey : keys[j + 1] > rowKey)) j++
      const k0 = keys[j]
      const k1 = keys[j + 1]
      const den = k1 - k0
      // 超出两端时钳制：外推会让「两山」在远离自身的 x 处算出 7 m 高的假值
      const t = Math.abs(den) < 1e-9 ? 0 : Math.min(1, Math.max(0, (rowKey - k0) / den))
      const z0 = rowZ(rows[j], inner, v)
      const z1 = rowZ(rows[j + 1], inner, v)
      if (z0 === null || z1 === null) return null
      return z0 + (z1 - z0) * t
    },
  }
}
