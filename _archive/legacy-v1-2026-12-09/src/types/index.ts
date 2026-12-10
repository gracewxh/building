/**
 * 全量类型定义
 * ---------------------------------------------------------------
 * 分层约定：
 *  - 参数层  BuildingParams           （UI 可调的原始输入）
 *  - 模数层  Modulus                  （由斗口推导出的全部实际尺寸，单位 m）
 *  - 布局层  Placement                （纯数据，不依赖 three.js）
 *  - 渲染层  AssetRegistry / 各 builder（消费上面两层）
 */

/** 屋顶类型 */
export type RoofType = 'wudian' | 'xieshan' | 'xuanshan' | 'yingshan' | 'luding'

/** 坡顶形态：尖山（有正脊）/ 卷棚（无正脊，罗锅脊） */
export type RidgeForm = 'jianshan' | 'juanpeng'

/** 斗科类型：与 ACA Builder 资产库 `<类型>.柱头科 / .平身科 / .角科` 一一对应 */
export type DougongType =
  | 'yidousansheng' // 一斗三升
  | 'doukouDanAng' // 斗口单昂
  | 'danqiaoDanAng' // 单翘单昂
  | 'doukouZhongAng' // 斗口重昂
  | 'danqiaoZhongAng' // 单翘重昂

/** 装修类型 */
export type WallType = 'wall' | 'geshan' | 'kanchuang'

/** 构件层名（与 ACA 的集合命名 1-台基层 … 8-瓦作层 对齐） */
export type LayerName =
  | 'platform' // 1-台基层
  | 'columns' // 2-柱网层
  | 'walls' // 3-装修层
  | 'dougong' // 4-斗栱层
  | 'beams' // 5-梁架层
  | 'rafters' // 6-椽架层
  | 'tiles' // 8-瓦作层
  | 'ridges' // 屋脊/脊兽

/** 资源键：全部 .glb 模板的类型键，集中写在 config/assets.ts */
export type AssetKey =
  | 'dougong.pillar' // 柱头科
  | 'dougong.fillgap' // 平身科（补间）
  | 'dougong.corner' // 角科（转角）
  | 'beam.frame' // 梁架（桁架）
  | 'ridge.chiwen' // 正吻
  | 'ridge.chuishou' // 垂兽
  | 'ridge.taoshou' // 套兽
  | 'ridge.baoDing' // 宝顶
  | 'ridge.paoshou' // 走兽（成套）

/** 建筑参数 */
export interface BuildingParams {
  /** 斗口尺寸（m）。标准斗口 0.08 */
  doukou: number
  /** 面阔开间数（3/5/7/9，奇数） */
  bayCount: number
  /** 开间宽度（以斗口计）序列；留空则按 明间 77 / 次间 66 / 梢间 55 / 尽间 44 生成 */
  baySpansDk?: number[]
  /** 进深步架数（2/4/6，偶数） */
  depthSteps: number
  /** 单步架长度（斗口）——清式常取 22 斗口（两攒当） */
  stepDk: number
  /** 屋顶类型 */
  roofType: RoofType
  /** 尖山 / 卷棚 */
  ridgeForm: RidgeForm
  /** 是否做斗科 */
  useDougong: boolean
  /** 斗科类型 */
  dougong: DougongType
  /** 举架系数序列（自檐步向上） */
  liftRatios: number[]
  /** 推山系数（0~0.25，仅庑殿/盝顶生效） */
  push: number
  /** 收山（斗口倍数，仅歇山生效） */
  retract: number
  /** 翼角起翘（斗口倍数，清式"翘四"= 4 椽径 = 6 斗口） */
  lift: number
  /** 翼角出冲（斗口倍数，清式"冲三"= 3 椽径 = 4.5 斗口） */
  flare: number
  /** 装修类型 */
  wallType: WallType
  /** 台明高（柱径倍数） */
  platformHeight: number
  /** 是否做踏跺 */
  steps: boolean
  /** 屋面是否排布筒瓦实例 */
  tileInstances: boolean
  /** 彩画配色 */
  paintScheme: PaintScheme
}

export type PaintScheme = 'hexicaihua' | 'xuanzi' | 'sujiang'

/** 单个开间 */
export interface Bay {
  index: number
  /** 开间中心 x（m，建筑坐标系，x 为面阔方向） */
  center: number
  /** 净宽（m） */
  width: number
  /** 该开间斗科总攒数（含两端柱头科）= 间隔数 + 1 */
  spans: number
  /** 攒当间隔数（= 面阔 / 11 斗口） */
  gaps: number
  /** 斗科间距（m），= 11 斗口 */
  spacing: number
}

/** 一根檩（桁） */
export interface Purlin {
  /** 自檐口起算的第几步（0 = 檐檁） */
  step: number
  /** z 坐标（m，进深方向）；脊檁 z=0 */
  z: number
  /** 檩上皮标高（m） */
  y: number
  /** 檩径（m） */
  d: number
  /** 名称 */
  name: string
  /** 是否为脊檁 */
  isRidge: boolean
  /** 与檐口的水平距离（m，沿坡向，用于举架剖面） */
  run: number
  /** 举高（相对檐檁，m） */
  rise: number
}

/** 模数层输出：所有尺寸都是 m */
export interface Modulus {
  dk: number
  /** 柱径 = 6 斗口 */
  pd: number
  bays: Bay[]
  /** 通面阔（檐柱中线之间，m） */
  totalX: number
  /** 通进深（檐柱中线之间，m） */
  totalZ: number
  /** 檐柱高（m） */
  pillarH: number
  /** 檐柱径（m） */
  pillarD: number
  /** 台明高（m） */
  platformH: number
  /** 斗科层高（m） */
  dgH: number
  /** 斗科出跳总深（m，自柱中线外皮算） */
  dgOut: number
  /** 檐出：檐椽平出 + 飞椽平出（m） */
  eaveOut: number
  /** 柱头标高（台明顶 + 柱高，m） */
  pillarTopY: number
  /** 平板枋高（m） */
  pingbanfangH: number
  /** 斗科底（平板枋上皮）标高，m */
  dgBaseY: number
  /** 斗科顶（= 正心桁下皮）标高，m */
  dgTopY: number
  /** 檐檁（正心桁）中心标高，m */
  eavePurlinY: number
  /** 檩位（前后对称，含脊檁） */
  purlins: Purlin[]
  /** 檐口（瓦面最低点）标高，m */
  eaveEdgeY: number
  /** 脊标高（瓦面上皮），m */
  ridgeY: number
  /** 正脊半长（m） */
  ridgeHalf: number
  /** 檐口平面半宽、半深（含出檐，m） */
  eaveHalfX: number
  eaveHalfZ: number
  /** 柱位 x 坐标 */
  pillarXs: number[]
  /** 柱位 z 坐标 */
  pillarZs: number[]
  /** 山花平面 |x|（歇山），用于裁剪屋面 */
  shanhuaX: number
  /** 山花底标高（歇山） */
  shanhuaY: number
  /** 单步架水平长（m） */
  stepLen: number
}

/** 布局层输出：一个待实例化/待生成的位置 */
export interface Placement {
  templateKey: AssetKey
  /** 世界坐标（m）。y 为构件底部标高（原点在底心） */
  position: [number, number, number]
  /** 绕 Y 轴旋转（弧度）。0 = 出跳方向朝 +Z */
  rotationY: number
  /** 等比缩放（实际斗口 / 模板标准斗口） */
  scale: number
  meta: PlacementMeta
}

export interface PlacementMeta {
  kind: 'corner' | 'pillar' | 'fillgap'
  /** 所在面：S(+z 前檐) N(-z 后檐) E(+x 右山) W(-x 左山) */
  side: 'S' | 'N' | 'E' | 'W'
  /** 开间序号 */
  bay: number
  /** 该开间内第几攒（0 起） */
  indexInBay: number
  /** 选中的模板标准斗口（用于记录误差） */
  templateDoukou: number
  /** 因模板缺失而退化的类型，仅告警用 */
  degraded?: boolean
}

/** 斗科尺寸表条目：全部以斗口为单位 */
export interface DougongSpec {
  key: DougongType
  name: string
  /** 清式名称（踩数） */
  caiName: string
  /** 出跳层数（翘数） */
  qiao: number
  /** 昂层数 */
  ang: number
  /** 总踩数 */
  cai: number
  /** 总高（斗口） */
  heightDk: number
  /** 出跳总深（斗口，自柱中线向外） */
  outDk: number
  /** 资产库中的类型名前缀（用于拼 .柱头科 / .平身科 / .角科） */
  assetPrefix: string
}

/** 层重建签名与结果 */
export interface LayerBuild {
  name: LayerName
  group: import('three').Group
  /** 参数签名，用于增量重建判断 */
  signature: string
  /** 该层统计信息（写入 UI 的"构件统计"） */
  stats: { meshes: number; triangles: number; instances: number }
}

/** 资源模板信息 */
export interface AssetTemplate {
  key: AssetKey
  /** glb 实际加载对象（已归一化：原点 = 底面中心，单位 = 标准斗口下的米） */
  object: import('three').Group
  /** 模板原始尺寸（m，标准斗口下） */
  size: [number, number, number]
  /** 模板标准斗口（m） */
  standardDoukou: number
  /** 原始包围盒 */
  box: import('three').Box3
  /** 是否走了 fallback */
  fallback: boolean
  /** 原始节点烘焙的旋转（导出时带入，归一化后已抵消） */
  bakedRotationY: number
}

/** 导出配置 */
export interface ExportOptions {
  binary: boolean
  onlyVisible: boolean
}
