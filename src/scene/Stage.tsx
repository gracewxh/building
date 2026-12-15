/**
 * 场景外壳（spec 数据 → 真实构件）
 * ---------------------------------------------------------------------------
 * 当前已经接入：
 *   · 台明盒体              ← getTaimingData（40/40，docs/21）
 *   · 柱网柱 / 柱顶 / 预留柱 ← getPillarData（59/59，docs/22）
 *   · 檩条实体 / 椽架实体    ← getPurlinPos / getRafterData（docs/40）
 *   · 望板层（十类/盒体+点列+轮廓，docs/62 §9）← getWangbanData
 *
 * 檩 / 椽 / 飞椽 已走 Blender 资产（彩绘贴图，docs/41）；额枋 / 小额枋走程序化六棱柱 +
 * Blender 导出的 8 档彩画贴图（docs/55）；梁架仍程序化；瓦作尚未覆盖。
 */
import { Fragment, memo, Profiler, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { Canvas } from '@react-three/fiber'
import { Grid, Line, OrbitControls, useGLTF, useTexture } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  FrontSide,
  InstancedMesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Object3D,
  Plane,
  Quaternion,
  ShapeUtils,
  Vector2,
  Vector3,
  ExtrudeGeometry,
  Matrix4,
  Shape,
  RepeatWrapping,
  SRGBColorSpace,
  type DirectionalLight,
  type Group,
  type Material,
  type Texture,
  type Mesh,
} from 'three'
import { useFrame } from '@react-three/fiber'
import {
  DEFAULT_BDATA,
  getFloorGrid,
  getPurlinPos,
  getPillarData,
  getCornerRafterData,
  getRafterData,
  LR_STYLE_SET,
  type RafterBisect,
  type RafterItem,
  getTaimingData,
  getStepData,
  getDougongLayout,
  getDgFangData,
  resolveDougong,
  layoutGap,
  getBeamData,
  getEfangData,
  DEFAULT_DK,
  type FangSlot,
  getJinfangData,
  getBawangquanData,
  getQuetiData,
  getPingzuoData,
  computeSpliceCuts,
  type SpliceCut,
  type ClipRegion,
  type PingzuoBox,
  type RailingRun,
  quetiNodeName,
  type QuetiItem,
  getUpperFrameData,
  beamProfile,
  tieEndExtend,
  SPEC_DEPS,
  type TaimingItem,
  type StepPrism,
  type BuildingInstance,
  type DgPlacement,
  type PingbanfangItem,
  type DgFangItem,
  type FangItem,
  type BeamItem,
  type FrameBoxItem,
  type TieItem,
  roofOrigin,
  getWangbanData,
  type WangbanItem,
  getGridData,
  getTileDim,
  type TileGridItem,
  buildTileMesh,
  buildTileFaces,
  buildTilePieces,
  tileWidthReal,
  splitPiecesByHip,
  type TileKind,
  getRidgeData,
  bojiTopZ,
  hipBoundary,
  xieshanClipCurve,
  ROOF_STYLE,
  type RidgeItem,
  type BData,
} from '../core/spec'
import { up, diagMirrorPoint, diagSpec, type Triple3 } from './geom'
import { SHANHUA_PAINT_TYPE, WB_COLOR, wbGeometries } from './wangban-geo'
import {
  TILE_ASSET_URL,
  TILE_NODE,
  TILE_COLORS,
  tileMatrices,
  tileAssetParts,
  mirrorSigns,
  tileMatrix,
  splitByHandedness,
  mirrorGeometryX,
} from './tile-geo'
import { hipCutPlane, clipGeometryByPlane, type CutPlane } from './tile-clip'
import { bisectGeometryStats, fixWindingByNormals } from './bisect'
import { buildRidgePieces, cornerCurveFrom, BOARD_NODE, type RidgePiece } from './ridge-geo'
import { buildCornerEaveGeometry } from './corner-eave'
import {
  buildBentRidgeGeometry,
  buildCapBentGeometry,
  roundRidgeFronts,
  capRidgeFronts,
  bentRidgeMaterial,
  bentRidgeGeometryAsset,
} from './bent-ridge'

/** Blender Z-up → three Y-up */
/**
 * React Profiler 回调（诊断用）：累计场景子树每次 commit 的耗时到 `window.__prof`。
 *
 * 为什么需要它：R3F 的渲染循环不走 React，但**参数变更走**—— 滑块每动一下就是一次
 * setState，整棵场景子树 reconcile 一遍。只看 `renderer.info` 看不出这部分开销，
 * 拖参数时的 p90 帧耗时能反映出来，但要和「静止」区分开就必须有 commit 侧的计时。
 * 生产构建里 Profiler 也有少量开销，故只挂在场景子树一层，且回调里只做加法。
 */
/** 低端机贴图各向异性降到 1（8× 采样在集显上是纯开销），中高端保留 8 */
const TEX_ANISOTROPY = (typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 2) <= 4) ? 1 : 8

/** 按设备能力选像素比：低端机锁 1，避免 DPR=2 的 4× 片元量拖垮软件/集显渲染 */
function pickDpr(): number {
  if (typeof navigator === 'undefined') return 1
  const cores = navigator.hardwareConcurrency ?? 2
  if (cores <= 4) return 1
  if (cores <= 8) return Math.min(1.25, (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1))
  return Math.min(1.5, (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1))
}

const profOnRender = (_id: string, phase: string, actualDuration: number) => {
  const w = window as unknown as {
    __prof?: { n: number; total: number; max: number; phase: Record<string, number> }
  }
  const o = (w.__prof ??= { n: 0, total: 0, max: 0, phase: {} })
  o.n++
  o.total += actualDuration
  o.max = Math.max(o.max, actualDuration)
  o.phase[phase] = (o.phase[phase] ?? 0) + 1
}

/**
 * 细粒度派生缓存：只在 `deps` 字段值变化时重算。
 *
 * 默认的 `useMemo(..., [b])` 会因任何字段（哪怕只是柱高）变化而重算全部构件，
 * 而 `deps` 来自 `SPEC_DEPS`（Proxy 探测 50 个 golden 样本实测），
 * 例如改柱高时 getRafterData 的 25 个依赖字段无一变化 → 整条椽件链跳过。
 *
 * 注意：闭包捕获的 `b` 可能是上一次渲染的对象；当依赖字段未变时，
 * 其余字段本就不影响该函数结果，返回缓存值是安全的。
 */
function useFieldMemo<T>(
  b: BData,
  fn: (b: BData) => T,
  deps: readonly (keyof BData)[],
  extra?: readonly unknown[],
): T {
  // deps 长度由常量表固定，React 只比较元素值
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => fn(b), [...deps.map((k) => b[k]), ...(extra ?? [])])
}

/**
 * 构件组件的 memo 比较器：只有该函数依赖的字段之一变化时才重渲染。
 * 例：改柱高时，PurlinSkeleton / RafterSkeleton / TaimingPlatform 的依赖字段
 * 全部未变 → 直接跳过渲染，连 useFieldMemo 都不必执行。
 */
function bEqual(a: BData, b: BData, deps: readonly (keyof BData)[]): boolean {
  return deps.every((k) => Object.is(a[k], b[k]))
}
/** 合并某个组件涉及的全部 spec 依赖（去重） */
function mergeDeps(...groups: (readonly (keyof BData)[] | undefined)[]): readonly (keyof BData)[] {
  return [...new Set(groups.flatMap((g) => g ?? []))]
}

/**
 * Blender Rz(rz)·Ry(ry)·Rx(rx) → three Euler。
 * 坐标换轴 (x,y,z)_b → (x,z,y)_t 后，三轴旋转方向随之翻转：
 *   Rx_b → Rx_t(-rx), Ry_b → Rz_t(-ry), Rz_b → Ry_t(-rz)。
 * three 默认欧拉序是 XYZ，因此用四元数按 `Ry(-rz)·Rz(-ry)·Rx(-rx)` 组合。
 */
function instanceQuaternion(rotation: [number, number, number]): Quaternion {
  const [rx, ry, rz] = rotation
  const q = new Quaternion()
  q.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -rz))
  q.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -ry))
  q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -rx))
  return q
}

/** 单个建筑实例：台明 + 柱网 + 屋顶层（檩椽骨线） */
function BuildingInstanceView({
  inst,
  cut,
  order,
  onPickPillar,
  picked,
}: {
  inst: BuildingInstance
  /** 勾连搭裁剪面（见 spec/splice.ts），null/空 = 不裁 */
  cut?: SpliceCut[] | null
  /** 实例序号：台明用它的 polygonOffset 消 z-fighting（见 TaimingPlatform） */
  order?: number
  onPickPillar?: (id: string) => void
  picked?: string[]
  /** 点空白处（取消点选） */
  onMissPick?: () => void
}) {
  const q = useMemo(() => instanceQuaternion(inst.rotation), [inst.rotation])
  /**
   * 月台 = 只有台基的「空台」，台上不长建筑。
   *
   * 源码 `buildOther/buildTerrace.py:86-110` 造完 `terraceRoot` 后只调了
   * `buildPlatform.buildPlatform`（台明 / 踏跺）和 `buildFloor.buildPillars`
   * （柱网定位标识，而月台的 `pillar_net = 'pillar_hide'` 所以一根柱也不出）
   * —— 没有任何 buildRoof / buildDougong / buildFang / buildBeam。
   *
   * 渲染层此前对所有实例一视同仁，于是月台上空长出一整片**无柱的椽檩屋架**
   * 外加额枋/雀替/霸王拳；而 `combo_terrace` 的 bdata 只是从主建筑继承来的
   * 尺寸参数（x_rooms/y_rooms/rafter_count 都有值），所以各 spec 也能算出件数。
   * 这里按 combo_type 裁掉上部结构。
   */
  const isTerrace = inst.b.combo_type === 'combo_terrace'
  /**
   * 平坐层（`combo_pingzuo` / `roof_style=9`）没有自己的台明：
   * 源码里它的 `is_showPlatform = false`，楼板就是平坐的地面（buildBalcony）。
   */
  const isPingzuo = inst.b.roof_style === 9
  const noPlatform = inst.b.combo_type === 'combo_pingzuo' || inst.b.is_showPlatform === false
  /**
   * 分层开关（源码 build.py:1535-1560 / buildRoof.py:4163-4195）
   *
   * 组合建筑是「多个子建筑各管一层」：
   *   柱网 / 垂花柱  → is_showPillars，只出土柱网 + 额枋（不画梁架/椽/瓦）
   *   一殿 / 一卷    → is_showDougong/Beam/Rafter，只出斗栱 + 梁架 + 椽（不出柱、台明）
   * 渲染层此前不看这些开关，每个实例都画全套，于是垂花门叠出两套一模一样的屋面
   * （柱网、垂花柱两个实例也各画一套梁架），用户「一殿一卷垂花门不对」。
   *
   * 注意额枋 / 金枋 / 雀替 / 霸王拳在源码里挂在 `buildFloor.__buildFang`，
   * 由 `is_showPillars` 一并在 `buildPillars` 里调用 —— 不是 `is_showBeam`。
   */
  const showPillars = inst.b.is_showPillars
  const showDg = inst.b.is_showDougong
  const showBeam = inst.b.is_showBeam
  /** 瓦作层会强制拉起椽望（buildRoof.py:4163） */
  const showRafter = inst.b.is_showRafter || inst.b.is_showTiles
  /**
   * 三类裁剪分开包：
   *  · `all`  —— 整栋（目前不用，留作兜底）；
   *  · `base` —— 台明/踏跺/柱网/斗栱（面条屋中段要连这些一起挖，否则地板重叠、
   *    柱子戳在主建筑屋里）；
   *  · `roof` —— 只包屋面层（源码 `skip_colls` 也只跳过台基/柱网/墙体）。
   * 屋面与屋面以外必须分成两棵子树，才能各包一层。
   */
  const allCuts = cut?.filter((c) => c.scope === 'all') ?? []
  const baseCuts = cut?.filter((c) => c.scope === 'base') ?? []
  const roofCuts = cut?.filter((c) => c.scope !== 'all' && c.scope !== 'base') ?? []
  /** 屋面层 */
  const roofEl =
    !isTerrace && (isPingzuo || showBeam || showRafter) ? (
      <group position={[0, roofOrigin(inst.b), 0]}>
        {isPingzuo ? (
          /* 平坐：楼板 + 挂檐板 + 地栿 + 栏杆，无檩椽梁架 */
          <Pingzuo b={inst.b} />
        ) : (
          (() => {
            const roof = (
              <>
                {showRafter && <PurlinSolid b={inst.b} />}
                {showRafter && <RafterSkeleton b={inst.b} />}
                {/* 望板：椽望层的板，压住椽子当瓦面基层（docs/62）。`use_wangban` 是它的开关 */}
                {showRafter && inst.b.use_wangban && <WangbanLayer b={inst.b} />}
                {/* 瓦作：瓦面 + 屋脊（`is_showTiles` 开关，docs/63） */}
                {showRafter && inst.b.is_showTiles && (
                  <Suspense fallback={null}>
                    <TileLayer b={inst.b} />
                  </Suspense>
                )}
                {showBeam && <UpperFrame b={inst.b} />}
                {showBeam && <Beams b={inst.b} />}
              </>
            )
            /* 勾连搭 / 抱厦拼接：裁掉越过交线的那一段（docs/53、docs/56） */
            return <ClipWrap cuts={roofCuts}>{roof}</ClipWrap>
          })()
        )}
      </group>
    ) : null
  /** 屋面以外 */
  const head = (
    <>
      {!noPlatform && (
        <TaimingPlatform b={inst.b} netX={inst.netX} netY={inst.netY} order={order ?? 0} />
      )}
      {/* 踏跺：台明外沿的台阶（buildPlatform.py:276-700，见 docs/33） */}
      {!noPlatform && <Steps b={inst.b} netX={inst.netX} netY={inst.netY} />}
      {!isTerrace && showPillars && (
      <>
      {/*
        柱脚基准 = 台明顶面（z = platform_height）。
        getPillarData 的 location.z 是相对柱脚的局部值（0 = 柱脚，负值 = 插柱），
        roofOrigin = platform_height + pillar_height + dgLift 用的也是这个基准；
        不抬这一层，柱子会整根埋进台明（0.8 m），柱顶石和柱脚全部看不见。
      */}
      <group position={[0, inst.b.platform_height, 0]}>
        <PillarGrid
          b={inst.b}
          netX={inst.netX}
          netY={inst.netY}
          onPick={onPickPillar}
          picked={picked}
        />
        {/*
          额枋族 + 雀替：`getEfangData` / `getQuetiData` 的 z 都是**柱脚系绝对高度**
          （golden 的 efang location.z 直接就是 3.751 这类台明面以上高度），
          所以必须挂在柱脚基准层，不能跟梁架一起挂到 `roofOrigin`。
        */}
        <Suspense fallback={null}>
          <Fangs b={inst.b} />
          {/* 金枋与额枋族同为柱脚系绝对高度，同层挂载 */}
          <Jinfangs b={inst.b} />
          <Queti b={inst.b} />
          <Bawangquans b={inst.b} />
        </Suspense>
      </group>
      </>
      )}
      {!isTerrace && showDg && (
        /* 斗栱层根节点 = 柱顶（buildDougong.py:31-36 的 zLoc），dev 里 baseZ 再抬平板枋 */
        <group position={[0, inst.b.platform_height + inst.b.pillar_height, 0]}>
          <DougongLayer b={inst.b} />
        </group>
      )}
    </>
  )
  const body = (
    <>
      <ClipWrap cuts={baseCuts}>{head}</ClipWrap>
      {roofEl}
    </>
  )
  return (
    <group position={up(...inst.location)} quaternion={q}>
      <ClipWrap cuts={allCuts}>{body}</ClipWrap>
    </group>
  )
}

/**
 * 檩条实体（PurlinSolid）—— 用已闭合的 `getPurlinPos` 直接生成圆檩。
 *
 * 位置 / 长度 / 断面口径（全部来自 golden2 + 源码 const.py）：
 *  · 每根檩是沿 X 通长的圆木，半长 = `pts[i].x`（推山 / 收山时逐层收进），
 *    直径 = 4·DK（`HENG_COMMON_D=4`，golden 中 jinheng dim=[L,4DK,4DK]）。
 *  · pts 是半边剖面（y 从檐口递减到脊 0）；除脊（y=0）外前后坡各一根 → mirror Y。
 *  · 庑殿 / 歇山 / 腰檐 / 勾连搭另有两山檐檩（沿 Y，x=±pts[0].x）。
 *  · 檩下垫板 / 枋、脊上伏脊木按实测 DK 偏移：
 *      垫板中心 = 桁心 − 4DK，截面 1.5DK(进深) × 4DK(高)
 *      枋中心   = 桁心 − 7.8DK，截面 3DK(进深) × 3.6DK(高)
 *      伏脊木心 = 脊桁 + 3.5DK，直径 4DK
 *    （用 record 自带 bdata 快照时 dz/DK 恒为 4 / 3.8 / 3.5，见 docs/06 §5.2）
 *
 * 注意：这是**实体渲染**，不追求 getPurlinData 的逐件对账——该数据层的分段
 * （挑檐桁按间断开、脊枋长度递推）在 docs/00 标注内部公式未知，TS 端未实现。
 * 主檩的位置来自 50/50 闭合的 getPurlinPos，可放心作为几何基准。
 */
const PURLIN_RADIUS_DK = 2 // 直径 4DK
const BAN_DROP_DK = 4
const FANG_DROP_DK = 7.8
const FUJIMU_RISE_DK = 3.5

const PurlinSolid = memo(
  function PurlinSolid({ b }: { b: BData }) {
    const pts = useFieldMemo(b, getPurlinPos, SPEC_DEPS.getPurlinPos)

    const solids = useMemo(() => {
      const dk = b.DK
      const r = PURLIN_RADIUS_DK * dk
      type Cyl = { pos: [number, number, number]; len: number; axis: 'x' | 'y'; r: number; kind: string }
      type Box = { pos: [number, number, number]; size: [number, number, number]; kind: string }
      const cyls: Cyl[] = []
      const boxes: Box[] = []

      pts.forEach((p, i) => {
        const isRidge = Math.abs(p.y) < 1e-6
        const half = Math.max(p.x, 0.1)
        // 前后坡各一根（脊只一根）
        for (const sy of isRidge ? [1] : [1, -1]) {
          const z = sy * p.y // three 的 Z = Blender 进深 y
          const y = p.z // three 的 Y = Blender 标高 z
          cyls.push({ pos: [0, y, z], len: 2 * half, axis: 'x', r, kind: i === 0 ? 'tiao' : i === 1 ? 'zheng' : 'jin' })
          // 垫板 + 枋（金桁与脊桁有；挑檐桁/正心桁下方是斗栱/柱，不设）
          if (i >= 2) {
            boxes.push({
              pos: [0, y - BAN_DROP_DK * dk, z],
              size: [2 * half, 4 * dk, 1.5 * dk],
              kind: 'ban',
            })
            boxes.push({
              pos: [0, y - FANG_DROP_DK * dk, z],
              size: [2 * half, 3.6 * dk, 3 * dk],
              kind: 'fang',
            })
          }
        }
        // 伏脊木：脊檩正上方一根
        if (isRidge && i === pts.length - 1) {
          cyls.push({ pos: [0, p.z + FUJIMU_RISE_DK * dk, 0], len: 2 * half, axis: 'x', r, kind: 'fujimu' })
        }
      })

      // 两山檐檩 / 正心桁：庑殿 / 歇山 / 腰檐 / 勾连搭
      if (LR_STYLE_SET.includes(b.roof_style) && pts.length >= 2) {
        for (const i of [0, 1]) {
          const p = pts[i]
          const x = Math.max(p.x, 0.1)
          const spanY = Math.max(p.y, 0.1)
          for (const sx of [1, -1]) {
            cyls.push({ pos: [sx * x, p.z, 0], len: 2 * spanY, axis: 'y', r, kind: i === 0 ? 'tiao' : 'zheng' })
          }
        }
      }

      return { cyls, boxes }
    }, [pts, b.DK, b.roof_style])

    return (
      <group>
        {solids.cyls.map((c, i) => (
          <SolidAsset
            key={i}
            assetKey="purlin"
            // three 坐标 (x,y,z) 反解回 ACA (x=面阔, y=进深, z=标高)
            location={[c.pos[0], c.pos[2], c.pos[1]]}
            dim={[c.len, 2 * c.r, 2 * c.r]}
            extraRotY={c.axis === 'y' ? Math.PI / 2 : 0}
            name={`purlin.${c.kind}.${i}`}
          />
        ))}
        {solids.boxes.map((s, i) => (
          <mesh key={i} position={s.pos} castShadow receiveShadow>
            <boxGeometry args={s.size} />
            <meshStandardMaterial color={s.kind === 'ban' ? '#b08a3f' : '#6d4b22'} roughness={0.82} />
          </mesh>
        ))}
      </group>
    )
  },
  (prev, next) => bEqual(prev.b, next.b, SPEC_DEPS.getPurlinPos),
)

/** 台明实体（diff:platform 40/40）：5 类盒体 + mirror_axis 展开 */
const TaimingPlatform = memo(
  function TaimingPlatform({
    b,
    netX,
    netY,
    order = 0,
  }: {
  b: BData
  netX?: number[]
  netY?: number[]
  /**
   * 实例序号（组合里的第几栋）。
   *
   * 组合建筑的子建筑各建自己的台明，而每块台明都按自己的柱网外扩
   * `platform_extend`，于是相邻两栋的台明在平面上必然重叠一段
   * （三卷勾连搭中殿与前殿重叠 25×3.2 m），顶面又都在同一标高
   * （`platform_height` 从根节点同步）—— 两组共面三角形互相抢深度，
   * 视角一动就是一片闪斑（用户「台基重合有闪烁」）。
   *
   * 源码在 Blender 里也是这么叠的，只是 EEVEE 的深度精度掩盖了；
   * 这里给每栋台明一个递增的 polygonOffset，让共面处**稳定**由
   * 「序号大的那栋」胜出 —— 同色同材质，看不出来，但不闪了。
   */
  order?: number
}) {
  const g = useFieldMemo(b, getFloorGrid, SPEC_DEPS.getFloorGrid)
  const nx = netX ?? g.netX
  const ny = netY ?? g.netY
  const items = useFieldMemo(b, (bb) => getTaimingData(bb, nx, ny), SPEC_DEPS.getTaimingData, [nx, ny])

  const boxes = useMemo(() => {
    const out: { key: string; loc: [number, number, number]; dim: [number, number, number]; color: string; opacity: number }[] = []
    const push = (
      it: TaimingItem,
      sx: number,
      sy: number,
      suffix: string,
      color: string,
      opacity = 1,
    ) => {
      const L = it.location
      const D = it.dimensions
      out.push({
        key: `${it.type}-${out.length}-${suffix}`,
        loc: [L[0] * sx, L[1] * sy, L[2]],
        dim: [D[0], D[2], D[1]], // Blender (x,y,z) → three (x,z,y)
        color,
        opacity,
      })
    }
    for (const it of items) {
      switch (it.type) {
        case 'earth':
          push(it, 1, 1, 'earth', '#9b8d73')
          break
        case 'floor':
          push(it, 1, 1, 'floor', '#d7cfc0')
          break
        case 'corner':
          // 源码 buildPlatform.py:189-193：埋头角柱 X/Y 四面镜像
          for (const sx of [1, -1]) for (const sy of [1, -1]) push(it, sx, sy, 'corner', '#91836b')
          break
        case 'around':
          push(it, 1, 1, 'around', '#b4a98f')
          if (it.mirror_axis?.[0]) push(it, -1, 1, 'around-x', '#b4a98f')
          if (it.mirror_axis?.[1]) push(it, 1, -1, 'around-y', '#b4a98f')
          break
        case 'side_brick':
          push(it, 1, 1, 'side', '#c8bfae')
          if (it.mirror_axis?.[0]) push(it, -1, 1, 'side-x', '#c8bfae')
          if (it.mirror_axis?.[1]) push(it, 1, -1, 'side-y', '#c8bfae')
          break
      }
    }
    return out
  }, [items])

  /**
   * 按「颜色 + 透明度」合批：每栋台明的盒子少则几十、多则上百，
   * 逐个 `<mesh><boxGeometry/><meshStandardMaterial/></mesh>` 就是上百次 draw call
   * + 上百份材质。这里改成单位盒 + 每实例缩放矩阵，同色只画一次。
   * `order` 的 polygonOffset 在同一栋内恒定，合批后仍是同一套深度偏移，观感不变。
   */
  const batches = useMemo(() => {
    const map = new Map<string, { key: string; color: string; opacity: number; matrices: Matrix4[]; material: Material }>()
    for (const box of boxes) {
      const k = `${box.color}|${box.opacity}`
      let b = map.get(k)
      if (!b) {
        b = {
          key: k,
          color: box.color,
          opacity: box.opacity,
          matrices: [],
          material: new MeshStandardMaterial({
            color: box.color,
            roughness: 0.96,
            transparent: box.opacity < 1,
            opacity: box.opacity,
            polygonOffset: order > 0,
            polygonOffsetFactor: -(order + 1),
            polygonOffsetUnits: -(order + 1) * 2,
          }),
        }
        map.set(k, b)
      }
      b.matrices.push(new Matrix4().compose(new Vector3(...up(...box.loc)), new Quaternion(), new Vector3(...box.dim)))
    }
    return [...map.values()]
  }, [boxes, order])

  return (
    /**
     * `order` 还兼作竖向微抬（每栋 +1.2 mm）：polygonOffset 只改深度值，
     * 遇到共面且同 offset 的构件（同栋台明的阶条石与缶地）仍可能打架；
     * 抬 1.2 mm 后深度差远超 24 位深度缓冲精度，且肉眼与柱脚都看不出来。
     */
    <group position={[0, order * 0.0012, 0]}>
      {batches.map((b) => (
        <TileBatch
          key={b.key}
          name={`taiming.batch.${b.key}`}
          geometry={UNIT_BOX}
          material={b.material}
          matrices={b.matrices}
        />
      ))}
    </group>
  )
  },
  (prev, next) =>
    bEqual(prev.b, next.b, SPEC_DEPS.getTaimingData) &&
    prev.netX === next.netX &&
    prev.netY === next.netY,
)

/**
 * 平坐（roof_style = 9）—— 楼阁腰部的平台层
 *
 * 源码 `buildBalcony.py`：楼板 + 挂檐板 + 地栿，楼上再做一圈栏杆。
 * 数据在 `spec/balcony.ts`（栏杆数据 24/24 副与 golden 对账命中，见 docs/51），
 * 这里只做装配与上色。
 *
 * 颜色分工（对应源码材质）：
 *   楼板   `PlatformFloor` 方砖 → 灰米
 *   挂檐板 `GuayanBan` 木板   → 木褐
 *   地栿 / 望柱 / 扶手 / 折柱 / 枋 `Paint` 红漆
 *   牙子 / 绦环板 木本色
 */
/**
 * 挂檐板贴图 `挂檐板.jpg` 的宽高比（1024×63）。源码 UV 走
 * `cube_project(cube_size = 板高, correct_aspect=True)`，一幅正好占
 * `宽高比 × 板高` 米（实测 W=8/H=0.4 → u 跨度 1.2304 ⇒ 6.5 m = 16.25×0.4）。
 */
const GUAYANBAN_ASPECT = 1024 / 63

const PINGZUO_COLOR: Record<string, string> = {
  floor: '#d3cab8',
  eave_fb: '#8a6446',
  eave_lr: '#8a6446',
  difu_fb: '#9c4030',
  difu_lr: '#9c4030',
}
const RAILING_RED = '#9c4030'
const RAILING_WOOD = '#c8a06a'
/** 净瓶：源码用 `railing_vase` 资产（瓶形），这里按细圆柱近似 */
const VASE_RADIUS = 0.022

const Pingzuo = memo(
  function Pingzuo({ b }: { b: BData }) {
    const data = useFieldMemo(b, getPingzuoData, SPEC_DEPS.getPingzuoData)

    const boxes = useMemo(
      () =>
        data.boxes.map((it: PingzuoBox) => ({
          key: `${it.kind}-${it.loc.map((v) => v.toFixed(3)).join(',')}`,
          kind: it.kind,
          loc: it.loc,
          dim: it.dim,
          color: PINGZUO_COLOR[it.kind] ?? '#b9ab92',
        })),
      [data.boxes],
    )

    return (
      <group>
        {boxes.map((box) =>
          box.kind === 'eave_fb' || box.kind === 'eave_lr' ? (
            /*
             * 挂檐板：不是纯色木板，是 `Paint.FasciaBoard.Red` 的深红底金如意卷草
             * （源码 `__paintFrontBack`：前后檐面贴花纹、UV 按板高立方投影）。
             * 幅宽 = 图宽高比 × 板高，见 docs/52；两山那副转 90° 让长轴沿进深。
             */
            <SolidAsset
              key={box.key}
              assetKey="guayanban"
              name={box.kind}
              location={box.loc}
              dim={
                box.kind === 'eave_fb'
                  ? [box.dim[0], box.dim[2], box.dim[1]]
                  : [box.dim[1], box.dim[2], box.dim[0]]
              }
              rotation={box.kind === 'eave_lr' ? [0, 0, Math.PI / 2] : [0, 0, 0]}
              repeatX={
                (box.kind === 'eave_fb' ? box.dim[0] : box.dim[1]) /
                (GUAYANBAN_ASPECT * box.dim[2])
              }
            />
          ) : (
            <mesh key={box.key} position={up(box.loc[0], box.loc[1], box.loc[2])} castShadow receiveShadow>
              <boxGeometry args={[box.dim[0], box.dim[2], box.dim[1]]} />
              <meshStandardMaterial color={box.color} roughness={0.92} />
            </mesh>
          ),
        )}
        {data.railings.map((run: RailingRun) => (
          <RailingRunView key={`rail.${run.id}`} run={run} />
        ))}
      </group>
    )
  },
  (a, b) => bEqual(a.b, b.b, SPEC_DEPS.getPingzuoData),
)

/** 一副栏杆：局部坐标系 +X 沿栏杆长度，原点在楼板面 */
const RailingRunView = memo(function RailingRunView({ run }: { run: RailingRun }) {
  const items = useMemo(() => {
    const out: { key: string; loc: [number, number, number]; dim: [number, number, number]; color: string }[] = []
    const red = RAILING_RED
    const wood = RAILING_WOOD
    for (const p of run.parts) {
      const color =
        p.type === 'yazi' || p.type === 'taohuan' ? wood : p.type === 'jingping' ? '#b0503a' : red
      if (p.loc) {
        out.push({
          key: `${p.type}.${out.length}`,
          loc: p.loc,
          dim: p.dim ?? [0.05, 0.05, p.vaseH ?? 0.3],
          color,
        })
      } else if (p.locFirst && p.count && p.offsetX) {
        for (let n = 0; n < p.count; n++) {
          out.push({
            key: `${p.type}.${n}`,
            loc: [p.locFirst[0] + n * p.offsetX, p.locFirst[1], p.locFirst[2]],
            dim: p.dim ?? [0.05, 0.05, p.vaseH ?? 0.3],
            color,
          })
        }
      }
    }
    return out
  }, [run])

  // 净瓶单独用圆柱，别的一律方盒
  const vaseDims = useMemo(() => {
    const z = new Set<number>()
    for (const p of run.parts) if (p.type === 'jingping' && p.vaseH != null) z.add(p.vaseH)
    return z
  }, [run])

  return (
    <group position={up(...run.location)} rotation={[0, -run.rotation[2], 0]}>
      {items.map((it) => {
        const isVase = it.key.startsWith('jingping') && vaseDims.size > 0
        if (isVase) {
          return (
            <mesh key={it.key} position={up(...it.loc)} castShadow>
              <cylinderGeometry args={[VASE_RADIUS, VASE_RADIUS * 1.35, it.dim[2], 10]} />
              <meshStandardMaterial color={it.color} roughness={0.85} />
            </mesh>
          )
        }
        return (
          <mesh key={it.key} position={up(...it.loc)} castShadow receiveShadow>
            <boxGeometry args={[it.dim[0], it.dim[2], it.dim[1]]} />
            <meshStandardMaterial color={it.color} roughness={0.9} />
          </mesh>
        )
      })}
    </group>
  )
})

/** 踏跺石材：比阶条石略暖，与方砖缦地区分 */
const STEP_STONE = '#cdc4b0'

/**
 * 三角棱柱（垂带 / 象眼石）。
 *
 * 剖面定义在 Blender 的 (y, z) 平面、沿 x 挤出。three 的 ExtrudeGeometry
 * 把 shape 放在 XY 平面沿 +Z 挤出，所以 shape 点取 `(z, y)`：
 *   shape.x = Blender z → three y
 *   shape.y = Blender y → three z
 *   挤出方向          → three x
 * 置换 `(a, b, t) → (t, a, b)` 是循环置换（det=+1），法线不翻转，可用 FrontSide。
 * 注意点序要转成 shape 平面内的逆时针，否则端面法线朝内。
 */
function PrismMesh({ prism }: { prism: StepPrism }) {
  const geo = useMemo(() => {
    const pts = prism.pts.map(([y, z]) => [z, y] as [number, number])
    let area = 0
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i]
      const [x2, y2] = pts[(i + 1) % pts.length]
      area += x1 * y2 - x2 * y1
    }
    if (area < 0) pts.reverse()

    const shape = new Shape()
    pts.forEach(([a, b], i) => (i === 0 ? shape.moveTo(a, b) : shape.lineTo(a, b)))
    shape.closePath()
    const g = new ExtrudeGeometry(shape, {
      depth: prism.width,
      bevelEnabled: false,
      curveSegments: 1,
    })
    g.applyMatrix4(
      new Matrix4().set(
        0, 0, 1, prism.cx - prism.width / 2,
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 0, 1,
      ),
    )
    g.computeVertexNormals()
    return g
  }, [prism])

  // 参数一变就重建几何，旧的必须显式释放（每个踏跺 4 条棱柱）
  useEffect(() => () => geo.dispose(), [geo])

  return (
    <mesh geometry={geo} name="step.prism" castShadow receiveShadow>
      <meshStandardMaterial color={STEP_STONE} roughness={0.95} />
    </mesh>
  )
}

/**
 * 踏跺（台阶）。
 *
 * 每座 = count 级踏步盒体 + 两侧「垂带 + 象眼石」三角棱柱；
 * 朝向用 group 的 yaw 统一处理，局部坐标里 +y 永远指向台明内侧
 * （与源码 stepProxy 的局部系一致，buildPlatform.py:445-470）。
 */
const Steps = memo(
  function Steps({ b, netX, netY }: { b: BData; netX?: number[]; netY?: number[] }) {
    const g = useFieldMemo(b, getFloorGrid, SPEC_DEPS.getFloorGrid)
    const nx = netX ?? g.netX
    const ny = netY ?? g.netY
    const units = useFieldMemo(
      b,
      (bb) => getStepData(bb, nx, ny),
      SPEC_DEPS.getStepData,
      [nx, ny],
    )

    return (
      <group>
        {units.map((u, i) => (
          <group
            key={`${u.dir}${i}`}
            name={`step.${u.dir}`}
            position={up(...u.center)}
            rotation={[0, u.yaw, 0]}
          >
            {u.boxes.map((bx, j) => (
              <mesh key={`bx${j}`} name="step.box" position={up(...bx.loc)} castShadow receiveShadow>
                {/* Blender (dx,dy,dz) → three (dx,dz,dy) */}
                <boxGeometry args={[bx.size[0], bx.size[2], bx.size[1]]} />
                <meshStandardMaterial color={STEP_STONE} roughness={0.95} />
              </mesh>
            ))}
            {u.prisms.map((p, j) => (
              <PrismMesh key={`pm${j}`} prism={p} />
            ))}
          </group>
        ))}
      </group>
    )
  },
  (prev, next) =>
    bEqual(prev.b, next.b, SPEC_DEPS.getStepData) &&
    prev.netX === next.netX &&
    prev.netY === next.netY,
)

/**
 * 资产统一处理：投影 + 只画正面。
 * 源 blend 的材质都是 doubleSided，但柱、柱础都是封闭网格，
 * 背面永远看不到，关掉可省一半光栅化。
 */
function prepareAsset(obj: Object3D) {
  obj.traverse((o) => {
    const m = o as unknown as {
      isMesh?: boolean
      castShadow?: boolean
      receiveShadow?: boolean
      material?: { side?: number } | { side?: number }[]
    }
    if (!m.isMesh) return
    m.castShadow = true
    m.receiveShadow = true
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : []
    for (const mat of mats) mat.side = FrontSide
  })
}

/* ============================================================================
 * 构件资产化（docs/41）：檩 / 椽 / 飞椽 / 枋 走 Blender 资产，彩绘贴图原样保留。
 * 资产由 scripts/blender/export-solid-assets.py 从 acaAssets.blend 导出，
 * 约定：长轴 = glTF X、居中原点；运行时按 golden dimensions 缩放 + ACA rotation 定位。
 * 梁架（金梁/蜀柱/趴梁等）源码本就是 addCube，无独立资产，保持程序化。
 * ========================================================================== */

/** 单元件资产在 glTF 空间的原始尺寸（导出脚本归一后实测，见 docs/41） */
const SOLID_ASSET_DIM: Record<string, [number, number, number]> = {
  purlin: [2, 0.321, 0.321],
  rafter: [2, 0.5, 0.5],
  flyrafter: [2, 0.5, 0.5],
  fang_big: [6.13, 0.48, 0.38],
  fang_small: [6.13, 0.48, 0.38],
  cornerbeam: [5.635, 0.36, 0.24],
  ccfang: [2.5, 0.32, 0.256],
  pingbanfang: [3.5, 0.16, 0.32],
  cornerbeam_s: [1, 0.36, 0.24],
  /**
   * 仔角梁：与 cornerbeam_s 同一个源对象 `Paint.samll-corner-rafter`（1×0.36×0.24）。
   * 源资产只是个「材质样板方盒」——真正的仔角梁在源码里是 `__drawCornerBeamChild`
   * 按 vectors 现拼的变截面（尾方、头斜切起翘），没有可套的模型。
   * 所以这里只借它的**材质**（底面转角龙 + 深绿漆），几何仍走数据挤出（docs/47）。
   */
  jiaoliang_child: [1, 0.36, 0.24],
  /** 由额垫板：`Plate.Grass`（垫板·公母草）长 6.13 × 高 0.16 × 厚 0.08 */
  youedianban: [6.13, 0.16, 0.08],
  /** 斗栱挑檐枋：`Paint.Cloud`（大青底 + 工王云），长 7.0 × 高 0.16 × 厚 0.08 */
  dg_tiaoyan: [7, 0.16, 0.08],
  /** 栱垫板（普通号）：`Dougong-Fill-Plate`，一攒一块 0.88 × 高 0.416 × 厚 0.04 */
  dg_board: [0.88, 0.416, 0.04],
  /** 栱垫板（小号，一斗三升用）：0.88 × 高 0.256 × 厚 0.04 */
  dg_board_s: [0.88, 0.256, 0.04],
  /**
   * 纯红漆方梁（金枋）：`Paint.Red`（Plastic007 红漆），长 2m 一根。
   * 源码 `M_FANG_JIN` 在 paintStyle='0' 下就是 `mat_oilpaint`，
   * `__paintMat` 对这类材质统一 `__setTileMat(CUBE, cubesize=2)` —— 每 2m 一幅。
   * 所以 base 长取 2（= cubesize），`tileLongAxisTexture` 的 `len/2` 正好对上。
   */
  paint_red: [2, 1, 1],
  /**
   * 挂檐板：`Paint.FasciaBoard.Red`（深红底 + 金色如意卷草，图 1024×63）。
   * 源对象在源码里是 box + `__paintFrontBack`，UV 走
   * `cube_project(cube_size = 板高, correct_aspect=True)` —— 实测一幅 =
   * `图片宽高比 × 板高`，所以这里导 1×1×1 立方体（每面 UV 0..1），
   * 运行时按 `repeat.x = 板长 / (宽高比 × 板高)` 平铺（见 docs/52）。
   */
  guayanban: [1, 1, 1],
}

/** 每个资产 key 对应的 GLB（含预加载） */
const SOLID_URLS: Record<string, string> = {
  purlin: '/models/solid/purlin.glb',
  rafter: '/models/solid/rafter.glb',
  flyrafter: '/models/solid/flyrafter.glb',
  fang_big: '/models/solid/fang_big.glb',
  fang_small: '/models/solid/fang_small.glb',
  cornerbeam: '/models/solid/cornerbeam.glb',
  ccfang: '/models/solid/ccfang.glb',
  pingbanfang: '/models/solid/pingbanfang.glb',
  cornerbeam_s: '/models/solid/cornerbeam_s.glb',
  jiaoliang_child: '/models/solid/cornerbeam_s.glb',
  youedianban: '/models/solid/youedianban.glb',
  dg_tiaoyan: '/models/solid/dg_tiaoyan.glb',
  dg_board: '/models/solid/dg_board.glb',
  dg_board_s: '/models/solid/dg_board_s.glb',
  paint_red: '/models/solid/paint_red.glb',
  guayanban: '/models/solid/guayanban.glb',
}
for (const u of new Set(Object.values(SOLID_URLS))) useGLTF.preload(u)
// 瓦作资产（一个 glb，13 件）—— 首帧就要用，和檩椽一起预取
useGLTF.preload(TILE_ASSET_URL)

/**
 * 长轴横幅彩画贴图的 UV 平铺（docs/42）。
 * 根因：ACA 源码把长构件按灯具/开间切段、每段 UV 铺满，龙纹密度恒定；
 * 资产化后一根 GLB 被 scale 到整栋长度，一张图被横向拉伸 N 倍。
 * 修法：识别「宽高比>3 的横幅贴图」（Paint.Purlin 等），
 * 按实例长度/资产基准长度设置 repeat.x，纹理改 RepeatWrapping；
 * 端面坐龙（≈1:1）与椽头彩画不在此列，保持原样。
 * 额枋 / 小额枋**不走这里**：源码是「一根枋一幅完整彩画」（docs/55）。
 * 只 clone 需要平铺的材质/贴图（数量少），避免全局污染。
 */
const LONG_BANNER_RATIO = 3
function tileLongAxisTexture(obj: Object3D, repeatX: number) {
  if (!isFinite(repeatX) || Math.abs(repeatX - 1) < 1e-4) return
  obj.traverse((o) => {
    const mesh = o as unknown as Mesh
    if (!mesh.isMesh || !mesh.material) return
    const cloneMat = (mat: Material): Material => {
      const tex = (mat as unknown as { map?: { image?: { width?: number; height?: number } } }).map as Texture | undefined
      const img = tex?.image as { width?: number; height?: number } | undefined
      if (!tex || !img?.width || !img?.height || img.width / img.height <= LONG_BANNER_RATIO) return mat
      const m = mat.clone()
      const t = tex.clone()
      t.wrapS = RepeatWrapping
      t.repeat.set(repeatX, 1)
      t.needsUpdate = true
      ;(m as unknown as { map: Texture }).map = t
      return m
    }
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(cloneMat) : cloneMat(mesh.material)
  })
}

/** 加载单元件资产模板（clone 前统一设置阴影/单面材质） */
function useSolidAsset(key: string): Object3D | null {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { scene } = useGLTF(SOLID_URLS[key] ?? SOLID_URLS.purlin)
  return useMemo(() => {
    const tpl = scene.clone(true)
    prepareAsset(tpl)
    return tpl
  }, [scene])
}

/**
 * 单元件资产实例：按 golden 的 dim 缩放、ACA location/rotation 定位。
 * location 是 ACA 坐标（x=面阔,y=进深,z=标高），rotation 是 ACA 欧拉角。
 * 资产长轴 glTF X 已居中，dim[0] 沿 X、dim[1]/dim[2] 为断面。
 * extraRot 用于把长轴 X 转到目标方向（如两山檩沿进深 = three Z）。
 */
const SolidAsset = memo(function SolidAsset({
  assetKey,
  location,
  dim,
  rotation = [0, 0, 0],
  extraRotY = 0,
  name,
  tileLongAxis = true,
  repeatX,
}: {
  assetKey: string
  location: [number, number, number]
  dim: [number, number, number]
  rotation?: [number, number, number]
  extraRotY?: number
  /** 便于调试/截图统计的对象名 */
  name?: string
  /**
   * 长轴贴图是否按长度平铺（docs/42）。默认 true（檩/枋这类长横幅）。
   * **单件一图的板件必须关掉**：栱垫板一块一幅火焰山形，整张图铺满一块板，
   * 按比例 crop 会切掉图案、并把火焰推离板心（见 docs/41 §6）。
   */
  tileLongAxis?: boolean
  /**
   * 显式指定长轴重复数（覆盖按 `scaleX` 的默认平铺）。
   * 挂檐板的幅宽 = `图宽高比 × 板高`，随 DK 变，用固定基准长度的比例会错位。
   */
  repeatX?: number
}) {
  const tpl = useSolidAsset(assetKey)
  const obj = useMemo(() => {
    if (!tpl) return null
    const o = tpl.clone(true)
    const base = SOLID_ASSET_DIM[assetKey] ?? SOLID_ASSET_DIM.purlin
    const scaleX = dim[0] / base[0]
    o.scale.set(scaleX, dim[1] / base[1], dim[2] / base[2])
    // 长轴彩画按「每资产基准长度一幅」平铺，抵消 scale.x 的横向拉伸（板件不平铺）
    if (tileLongAxis) tileLongAxisTexture(o, repeatX ?? scaleX)
    o.quaternion.copy(instanceQuaternion(rotation))
    if (extraRotY) o.quaternion.premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), extraRotY))
    if (name) o.name = name
    return o
  }, [tpl, assetKey, dim[0], dim[1], dim[2], rotation[0], rotation[1], rotation[2], extraRotY, name, tileLongAxis, repeatX])
  if (!obj) return null
  return <primitive object={obj} position={up(...location)} />
})

/** 柱础资产（acaAssets.blend → PlainColumnBase，1.037×1.037×0.3）；pyd 里是「柱础」，不是柱顶石 */
const PILLARBASE_URL = '/models/pillarbase.glb'
useGLTF.preload(PILLARBASE_URL)
/**
 * 资产空间里的柱径（`aData.pillar_source.dimensions.x` = 0.6179）。
 * buildFloor.py:434-436 的缩放规则：`scale = pd / pillar_source.dimensions.x`，
 * 即柱础按「真实柱径 / 资产柱径」等比缩放，不用柱顶石的 2PD 尺寸。
 */
const ASSET_PILLAR_D = 0.6179

interface BaseItem {
  /** 柱脚（台明面上的柱底）位置 */
  x: number
  y: number
  pillarZ: number
  /** 柱顶石中心（柱脚 − 0.13） */
  stoneZ: number
  /** 柱顶石 dimensions（2PD 见方、高 0.3） */
  dim: [number, number, number]
  /** 柱径，决定柱础等比缩放 */
  pd: number
}

/**
 * 柱顶石（立方体，数据输出）+ 柱础（资产，带鼓镜）。
 * 柱顶石按 `getPillarData` 的 dimensions 画，柱础按源码规则挂在柱脚下并等比缩放。
 */
function PillarBases({ items }: { items: BaseItem[] }) {
  const { scene } = useGLTF(PILLARBASE_URL)
  const tpl = useMemo(() => {
    const obj = scene.clone(true)
    const box = new Box3().setFromObject(obj)
    const c = box.getCenter(new Vector3())
    // 导出保留了源文件世界位置（x≈−13），平移到「底面中心 = 原点」
    obj.position.set(-c.x, -box.min.y, -c.z)
    prepareAsset(obj)
    return obj
  }, [scene])

  return (
    <group>
      {items.map((it, i) => (
        <group key={`zb${i}`}>
          {/* 柱顶石：等方石，大部分埋在台明里，顶面露出 0.02 */}
          <mesh position={up(it.x, it.y, it.stoneZ)} receiveShadow>
            <boxGeometry args={[it.dim[0], it.dim[2], it.dim[1]]} />
            <meshStandardMaterial color="#b8b2a4" roughness={0.95} />
          </mesh>
          {/* 柱础（带鼓镜）：底面贴柱脚，等比缩放 pd / 资产柱径 */}
          <group
            position={up(it.x, it.y, it.pillarZ)}
            scale={[it.pd / ASSET_PILLAR_D, it.pd / ASSET_PILLAR_D, it.pd / ASSET_PILLAR_D]}
          >
            <primitive object={tpl.clone(true)} />
          </group>
        </group>
      ))}
    </group>
  )
}

/** 资产加载前的程序化占位（同一位置，避免闪烁空档） */
function ProceduralBases({ items }: { items: BaseItem[] }) {
  return (
    <group>
      {items.map((it, i) => {
        const drumR = it.pd * 0.6
        const drumH = it.pd * 0.25
        return (
          <group key={`pb${i}`}>
            <mesh position={up(it.x, it.y, it.stoneZ)} receiveShadow>
              <boxGeometry args={[it.dim[0], it.dim[2], it.dim[1]]} />
              <meshStandardMaterial color="#b8b2a4" roughness={0.95} />
            </mesh>
            <mesh
              position={up(it.x, it.y, it.pillarZ + drumH / 2)}
              castShadow
              receiveShadow
            >
              <cylinderGeometry args={[drumR, drumR, drumH, 24]} />
              <meshStandardMaterial color="#a29a88" roughness={0.9} />
            </mesh>
          </group>
        )
      })}
    </group>
  )
}

/**
 * 柱身资产（acaAssets.blend → Pillar.Paint）。
 *
 * 源资产：0.618 × 0.618 × 5.0，两个材质槽
 *   · `Paint.Red`         —— 柱身红漆（color / roughness / normal 三张 1024 贴图）
 *   · `Paint.Pillar.Head` —— 柱头彩画带（z 4.0–4.985，青绿旋子）
 * pyd 的做法（buildFloor.py:344-370）：`pillarObj.dimensions = pillarData['dimensions']`，
 * 即把 5 m 资产**整体拉伸**成（柱径, 柱径, 柱高），彩画带随柱高等比伸缩。
 */
const PILLAR_URL = '/models/pillar.glb'
useGLTF.preload(PILLAR_URL)

/**
 * 垂花柱资产（acaAssets.blend → `Hanging-Pillar`）。
 *
 * 源码 `buildFloor.py:1163-1230`：
 *   · 资产**以顶部为原点**（`pillarZ = pillarHeight`，柱身向下悬垂）
 *   · 等比缩放 `pillarLiftScale = pd / src.dimensions.x`
 *     长度 = `src.dimensions.z × scale`（pd 0.22 → 0.606 m）
 *   · `dimensions = (pd, pd, 柱长)`，柱身与柱头雕花一起等比，不拉伸
 *   · 不做柱础 / 柱顶石
 *
 * 资产实测 0.5996 × 0.5996 × 1.6509（bbox z −1.651..0），5 个材质：
 * `Paint.Red` 柱身 / `Paint.Pillar.Head` 柱头彩画 / `Paint.Green.Dark` /
 * `Paint.Gold` / `Paint.Blue.Dark`（垂莲雕饰）。
 *
 * 旧实现（已废）用 `b.pillar_height` 当柱长画圆柱：垂花柱变成 3 m 落地长柱，
 * 从台明一直顶到柱顶，既没有雕花柱头，也挡住门洞 —— 用户「一殿一卷垂花门不对」。
 */
const HANGING_PILLAR_URL = '/models/hanging-pillar.glb'
useGLTF.preload(HANGING_PILLAR_URL)
/** `Hanging-Pillar` 原尺寸（顶部原点，几何在 −z 侧） */
const HP_SRC = { x: 0.5996, z: 1.6509 }

interface HangingItem {
  key: string
  x: number
  y: number
  /** 柱顶标高（数据层 location.z） */
  top: number
  /** 柱径（缩放基准） */
  pd: number
  /** 柱头下移量（源码 GN 的 Z 输入，单位 m） */
  headDrop: number
}

/**
 * 柱头下移量 —— 源码 `buildFloor.py:1211-1228`：
 *   headZ = −PILLAR_HEAD_DEFAULT·scale + EFANG_LARGE_H·dk
 *           + (use_smallfang ? (EFANG_SMALL_H + BOARD_YOUE_H)·dk : 0)
 *           + quetiH(=6DK)
 * 常量：PILLAR_HEAD_DEFAULT=1，EFANG_LARGE_H=6，EFANG_SMALL_H=4，
 *      BOARD_YOUE_H=2，QUETI_H_DK=6。
 * 这一段把柱头雕饰拉到额枋/雀替以下，柱身藏在枋后 —— 不下移的话
 * 整根垂花柱被额枋埋掉（柱顶 3.6、柱底 2.99，额枋 2.73..3.17）。
 */
function hangingHeadDrop(b: BData, pd: number): number {
  const scale = pd / HP_SRC.x
  const dk = b.DK
  const small = b.use_smallfang ? 6 * dk : 0
  return -1 * scale + 6 * dk + small + 6 * dk
}

function HangingPillars({ items }: { items: HangingItem[] }) {
  const { scene } = useGLTF(HANGING_PILLAR_URL)
  const tpl = useMemo(() => {
    const obj = scene.clone(true)
    // 导出时已把源对象位置归零，包围盒顶部在原点：不需要再平移
    prepareAsset(obj)
    return obj
  }, [scene])
  const clones = useMemo(() => {
    const n = items.length
    const out: Object3D[] = []
    for (let i = 0; i < n; i++) out.push(tpl.clone(true))
    return out
  }, [tpl, items.length])
  return (
    <group>
      {items.map((it, i) => {
        const k = it.pd / HP_SRC.x
        /**
         * 竖直把「柱头下移量」补进长度：GN 在 Blender 里是把柱头段整体下拉，
         * 导出的 GLB 是 Z=0 的形状，所以这里用「下移 + 竖向略拉伸」等效。
         * 竖向放大系数 = (L0 + headDrop) / L0，柱径不变（水平仍按 pd 等比）。
         */
        const kz = k * ((HP_SRC.z + Math.max(0, it.headDrop)) / HP_SRC.z)
        return (
          <primitive
            key={it.key}
            object={clones[i] ?? tpl}
            position={up(it.x, it.y, it.top - it.headDrop)}
            scale={[k, kz, k]}
          />
        )
      })}
    </group>
  )
}

interface BodyItem {
  /** 柱位 ID `x/y`（与 pillarID、踏跺 step_list 同一套编号） */
  id: string
  x: number
  y: number
  /** 柱底（台明面）标高 */
  z: number
  /** 数据层 dimensions：(柱径, 柱径, 柱高) */
  dim: [number, number, number]
}

function PillarBodies({
  items,
  onPick,
}: {
  items: BodyItem[]
  onPick?: (id: string) => void
}) {
  const { scene } = useGLTF(PILLAR_URL)
  const tpl = useMemo(() => {
    const obj = scene.clone(true)
    const box = new Box3().setFromObject(obj)
    const c = box.getCenter(new Vector3())
    const size = box.getSize(new Vector3())
    // 导出保留了源文件世界位置（x≈−13），平移到「底面中心 = 原点」
    obj.position.set(-c.x, -box.min.y, -c.z)
    prepareAsset(obj)
    return { obj, size }
  }, [scene])

  // 克隆池：柱数不变时复用节点，改柱高只更新外层变换，避免每次拖动都深拷贝整棵资产
  const pool = useRef<{ tpl: Object3D | null; list: Object3D[] }>({ tpl: null, list: [] })
  const clones = useMemo(() => {
    if (pool.current.tpl !== tpl.obj) pool.current = { tpl: tpl.obj, list: [] }
    const list = pool.current.list
    while (list.length < items.length) list.push(tpl.obj.clone(true))
    if (list.length > items.length) list.length = items.length
    return list.slice()
  }, [tpl, items.length])

  return (
    <group>
      {items.map((it, i) => (
        <group
          key={`body${i}`}
          name={`pillar.${it.id}`}
          position={up(it.x, it.y, it.z)}
          scale={[it.dim[0] / tpl.size.x, it.dim[2] / tpl.size.y, it.dim[1] / tpl.size.z]}
          onClick={
            onPick
              ? (e) => {
                  e.stopPropagation()
                  onPick(it.id)
                }
              : undefined
          }
          onPointerOver={
            onPick
              ? (e) => {
                  e.stopPropagation()
                  document.body.style.cursor = 'pointer'
                }
              : undefined
          }
          onPointerOut={
            onPick
              ? () => {
                  document.body.style.cursor = 'default'
                }
              : undefined
          }
        >
          <primitive object={clones[i]} />
        </group>
      ))}
    </group>
  )
}

/** 资产加载前的程序化占位（同一位置、同一尺寸，避免闪烁空档） */
function ProceduralBodies({ items }: { items: BodyItem[] }) {
  return (
    <group>
      {items.map((it, i) => (
        <mesh key={`pb${i}`} position={up(it.x, it.y, it.z + it.dim[2] / 2)} castShadow>
          <cylinderGeometry args={[it.dim[0] / 2, it.dim[0] / 2, it.dim[2], 16]} />
          <meshStandardMaterial color="#8f2f22" roughness={0.85} />
        </mesh>
      ))}
    </group>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// 斗栱层：平板枋 + 角科 / 柱头科 / 平身科（布局见 core/spec/dg-layout.ts）
// ─────────────────────────────────────────────────────────────────────────────

type DgAssetKind = 'corner' | 'pillar' | 'fillgap'

/**
 * 已导出到 `public/models/dg/` 的档位（6 档全导，见 scripts/blender/export-dougong.py）。
 * 留这个集合是安全阀：万一某档文件缺失，回退到 style 2 而不是让整个 Canvas 进 error。
 */
const DG_STYLE_EXPORTED = new Set<number>([0, 1, 2, 3, 4, 5])

/** 平坐档已导出的资产（`balcony-*.glb`，见 scripts/blender/export-dougong.py） */
const DG_BALCONY_EXPORTED: Record<DgAssetKind, Set<number>> = {
  corner: new Set<number>([0, 1, 2, 3, 4, 5]),
  pillar: new Set<number>([0, 1, 2, 3, 4, 5]),
  fillgap: new Set<number>([1, 2, 3, 4, 5]),
}
const dgStyleOf = (style: number) => (DG_STYLE_EXPORTED.has(style) ? style : 2)

/**
 * 斗栱资产：导出时保留了 blend 里的展示位偏移（根节点 translation ≈ (−22.5, 0, −6.5)）。
 * 其中 z = −6.5 正是**正心线**（`单翘单昂.正心枋.中` 的 Blender y 中心 = 6.5），
 * x 是资产在图标库里排开的列位，y = 0 是斗栱底面。
 * 因此把根节点 position 归零即可得到「柱心 / 正心 / 底面」为原点的标准斗栱，
 * 直接落到柱位，不需要 Box3 求中心（那样反而会把正心对到几何中心，偏半跳）。
 */
function useDgTemplate(kind: DgAssetKind, style: number, balcony = false) {
  /**
   * 平坐斗栱是**另一套资产**（源码 `dg_balcony_pillar_source` /
   * `dg_balcony_fillgap_source` / `dg_balcony_corner_source`，对象名
   * `单翘单昂.平坐` / `单翘单昂.平身科.平坐` / `单翘单昂.角科.平坐`），
   * 比屋面那套矮一层 —— 平坐楼板正压在它顶上，用屋面资产会戳穿楼板。
   * 角科同样有平坐版：`buildDougong.py:470` 在 rs=9 时切到
   * `dg_balcony_corner_source`，golden2 的平坐样本四角也都有 1 朵。
   */
  /**
   * 平坐资产只导出了「柱头科（6 档）」和「平身科（1~5 档）」：
   * 一斗三升没有平坐平身科（资产库缺 `一斗三升.平身科.平坐`），
   * 回退用屋面那档 —— 一斗三升本来就矮，不会戳穿楼板。
   */
  const hasBalcony = balcony && DG_BALCONY_EXPORTED[kind].has(style)
  const url = `/models/dg/${hasBalcony ? 'balcony-' : ''}${kind}-${style}.glb`
  const { scene } = useGLTF(url)
  return useMemo(() => {
    const obj = scene.clone(true)
    const root = obj.children[0] as Object3D | undefined
    if (root) root.position.set(0, 0, 0)
    prepareAsset(obj)
    return obj
  }, [scene])
}

/**
 * 柱头科自带的挑尖梁：导出时把 `dgPillarGN.Length` 钉在资产的原始长度 1.6，
 * 这里按每朵的 `tail` 把**梁尾那圈顶点**沿进深推到目标位置 —— 等价于源码
 * GN 里的 Set Position（`Offset = Length − 1.6`、`Selection = BeamEnd`），
 * 梁头那段（带卷杀 / 台阶，压在斗栱顶上）一个顶点都不动。
 *
 * 导出 yup 后 glTF z = −Blender y，所以梁尾端面是整份几何的 **z 最小端**；
 * 斗栱本体进深只到 ±0.83 m，不会撞上这个阈值。
 */
function stretchTiaojian(root: Object3D, tail: number, s: number) {
  const meshes: Mesh[] = []
  root.traverse((o) => {
    const m = o as Mesh
    if (m.isMesh && m.geometry) meshes.push(m)
  })
  if (!meshes.length) return
  let zMin = Infinity
  for (const m of meshes) {
    const pos = m.geometry.getAttribute('position')
    for (let i = 0; i < pos.count; i++) zMin = Math.min(zMin, pos.getZ(i))
  }
  const target = -tail / s
  if (!Number.isFinite(target) || Math.abs(target - zMin) < 1e-6) return
  const eps = 1e-3
  for (const m of meshes) {
    const g = m.geometry.clone()
    const pos = g.getAttribute('position')
    for (let i = 0; i < pos.count; i++) if (pos.getZ(i) <= zMin + eps) pos.setZ(i, target)
    pos.needsUpdate = true
    g.computeBoundingBox()
    g.computeBoundingSphere()
    m.geometry = g
  }
}

/**
 * 斗栱朝向一律**按位置重算**，不用 placement 的 rz。
 *
 * 依据：资产在 `rz = 0` 时昂嘴朝 **−y**（源码柱头科就摆在 `net_y[0]` 且 rz=0，
 * 而 `net_y[0] < 0`，两者对得上）。据此每个面只有一个正确角度：
 *   · 前后檐（rz ≡ 0 mod π）：y < 0 → 0，y > 0 → π
 *   · 两山（rz ≡ π/2 mod π）：x > 0 → π/2，x < 0 → −π/2
 *
 * 之前照抄 placement 的 rz 会有一整排反掉：平身科两侧都是 π（−y 那侧反），
 * 柱头科两侧都是 0（+y 那侧反）。源码靠 Mirror modifier 解决，我们按位置算。
 *
 * 角科单独处理：资产建模朝向比源码的 `n·90°` 少一格，补 +90°（俯视逆时针）。
 *
 * 提成模块级纯函数：合批要把它放进 useMemo 依赖，写在组件里每次渲染都是新引用。
 */
function dgYaw(kind: DgAssetKind, it: DgPlacement): number {
  if (kind === 'corner') return -it.rz + Math.PI / 2
  const frontBack = Math.abs(Math.sin(it.rz)) < 1e-6
  if (frontBack) return it.y < 0 ? Math.PI : 0
  return it.x > 0 ? Math.PI / 2 : -Math.PI / 2
}

/**
 * 斗栱模板拆成「part 列表」：GLTFLoader 把多 primitive 的 mesh 拆成多个 Mesh，
 * 于是每个 part = 一份几何 + 一种彩画材质（实测柱头科 6 个、平身科 5 个、角科 5 个）。
 * 合批按 part 一一对应建 InstancedMesh，几何/材质按引用取用，不 clone。
 */
type DgPart = { geometry: BufferGeometry; material: Material | Material[]; name: string }

function dgParts(root: Object3D): DgPart[] {
  const out: DgPart[] = []
  root.traverse((o) => {
    const m = o as Mesh
    if (!m.isMesh || !m.geometry || !m.material) return
    out.push({ geometry: m.geometry, material: m.material, name: m.name || `part${out.length}` })
  })
  return out
}

/**
 * 同一种斗栱摆 N 朵：按 (变体, part) 合批成 InstancedMesh（性能，docs/58）。
 *
 * 为什么要合：每朵斗栱的几何与彩画材质本来就**完全共享**（同一份 `*-<style>.glb`，
 * 由 `useGLTF` 缓存），却因为「每朵 clone 一份 Object3D」而每朵发 5~6 次绘制调用 ——
 * 3 间悬山实测 208 次（柱头科 8×6 + 平身科 32×5），每朵只有 1 万个三角形。
 * 瓶颈同椽子一样在驱动层提交，不在算力。
 *
 * 变体维度只有柱头科需要：挑尖梁长度随建筑变（`tail`），`stretchTiaojian` 改的是
 * 顶点位置而非刚体变换，所以 tail 不同的朵不能共用几何。按 `tail.toFixed(4)` 分组，
 * 实测 3 间悬山 8 朵 tail 全同（通檐 y_total/2）→ 只有 1 个变体，不碎。
 *
 * 每朵仍留一个**空 group 锚点**（无 mesh、零绘制调用），name 保持 `dg.<id>`，
 * 位置/旋转/缩放与实例矩阵逐位相同 —— 校验脚本与调试定位靠它，不用全改成读 instanceMatrix。
 */
function DgKindLayer({
  kind,
  style,
  items,
  scale,
  baseZ,
  balcony = false,
}: {
  kind: DgAssetKind
  style: number
  items: DgPlacement[]
  scale: [number, number, number]
  /** 斗栱底面相对柱顶：有平板枋时 = 2 DK */
  baseZ: number
  /** 平坐档（roof_style=9）用 `balcony-*.glb` 那套矮斗栱 */
  balcony?: boolean
}) {
  const tpl = useDgTemplate(kind, style, balcony)
  const s = scale[0] // dg_scale 是等比缩放（源码 copyObject(scale=dg_scale)）

  /** 变体键：只有柱头科的挑尖梁长度随朵变化，其余全部共用一个变体 */
  const variantOf = useCallback(
    (it: DgPlacement) => (kind === 'pillar' && !balcony ? it.tail.toFixed(4) : 'static'),
    [kind, balcony],
  )

  const batches = useMemo(() => {
    // ① 变体 → parts。同一 tail 的朵共用一套几何（柱头科梁尾拉伸的结果）
    const variants = new Map<string, DgPart[]>()
    for (const it of items) {
      const k = variantOf(it)
      if (variants.has(k)) continue
      if (k === 'static') {
        variants.set(k, dgParts(tpl))
      } else {
        // stretchTiaojian 内部是 `geometry.clone()` 后再替换，不会污染 tpl 的共享几何
        const c = tpl.clone(true)
        stretchTiaojian(c, it.tail, s)
        variants.set(k, dgParts(c))
      }
    }

    // ② 每 (变体, part) 一个 InstancedMesh
    const out: InstancedMesh[] = []
    const pos = new Vector3()
    const quat = new Quaternion()
    const axisY = new Vector3(0, 1, 0)
    const scl = new Vector3(scale[0], scale[1], scale[2])
    const m = new Matrix4()
    for (const [vk, parts] of variants) {
      const insts = items.filter((it) => variantOf(it) === vk)
      for (const p of parts) {
        const inst = new InstancedMesh(p.geometry, p.material, insts.length)
        insts.forEach((it, i) => {
          const [px, py, pz] = up(it.x, it.y, 0)
          m.compose(pos.set(px, py, pz), quat.setFromAxisAngle(axisY, dgYaw(kind, it)), scl)
          inst.setMatrixAt(i, m)
        })
        inst.instanceMatrix.needsUpdate = true
        inst.castShadow = true
        inst.receiveShadow = true
        // 整批覆盖整栋（同 RafterBatch）：逐批视锥剔除反而多一次计算
        inst.frustumCulled = false
        inst.name = `dgbatch.${kind}.${vk}.${p.name}`
        inst.userData = { kind, variant: vk, part: p.name, count: insts.length, balcony }
        inst.computeBoundingSphere()
        out.push(inst)
      }
    }
    return out
    // ⚠️ 不能只依赖 items.length：切屋顶形式时柱头科支数可能不变，但 tail
    // （廊间 vs 通檐、前后檐 vs 两山）会变，挑尖梁要按新 tail 重建几何。
  }, [tpl, items, kind, s, balcony, variantOf, scale[0], scale[1], scale[2]])

  useEffect(
    () => () => {
      // 只释放实例缓冲；几何/材质归 useGLTF 缓存，不能在这里 dispose
      for (const m of batches) m.dispose()
    },
    [batches],
  )

  return (
    <group position={[0, baseZ, 0]}>
      {batches.map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
      {/*
        每朵一个空锚点：name 仍是 `dg.<id>`，变换与实例矩阵逐位相同。
        没有 mesh ⇒ 零绘制调用，但校验脚本（`check-dg-tail-refresh.mjs`）与调试
        定位仍能按名字找到每一朵。
      */}
      {items.map((it) => (
        <group
          key={it.id}
          name={`dg.${it.id}`}
          userData={{ anchor: true, kind, variant: variantOf(it), id: it.id }}
          position={up(it.x, it.y, 0)}
          rotation={[0, dgYaw(kind, it), 0]}
          scale={scale}
        />
      ))}
    </group>
  )
}

/** 平板枋：贯穿整栋的扁枋（宽 3.5 DK × 高 2 DK），两坡顶山面裁到内圈柱位 */
function Pingbanfangs({ items }: { items: PingbanfangItem[] }) {
  return (
    <group>
      {items.flatMap((p, i) =>
        (p.mirrorX ? [-1, 1] : [1]).flatMap((sx) =>
          (p.mirrorY ? [-1, 1] : [1]).map((sy) => {
            // 裁剪：山面只保留 |y| ≤ cutHalf 的一段（源码 buildDougong.py:118-139 的 bisect）
            const len = p.cutHalf !== undefined ? Math.abs(p.cutHalf) * 2 : p.lx
            return (
              // 平板枋走 Blender 资产（Pingban-Fang.Dragon，龙纹）；绕 three Y 转 -rz
              <SolidAsset
                key={`pbf${i}.${sx}.${sy}`}
                assetKey="pingbanfang"
                location={[p.cx * sx, p.cy * sy, p.cz]}
                dim={[len, p.lh, p.lw]}
                extraRotY={-p.rz}
              />
            )
          }),
        ),
      )}
    </group>
  )
}

/**
 * 斗栱层之间的连接枋（正心枋 / 拽枋 / 挑檐枋 / 井口枋 / 栱垫板）
 *
 * 截面与分层取自 `acaAssets.blend` 里柱头科子对象的实测尺寸
 * （`core/spec/dg-fang.ts` 的 FANG_TABLE），三套材质按源码 `mat.paint` 分派：
 *
 *  · fang     斗栱连接件（`M_FANG_DGCONNECT`）→ 通用 `Paint.Fang` 彩画（`fang_big`）
 *  · tiaoyan  挑檐枋（`M_FANG_TIAOYAN` → `aData.mat_paint_cloud`）：
 *             **工王云**，且源码 `__paintFrontBack` 只在前后面做彩画、上下两面留大青
 *             → 资产 `Paint.Cloud`（7.0×0.08×0.16，slot0 大青 / slot1 工王云）
 *  · board    栱垫板（`M_BOARD_DG` / `M_BOARD_DG_S` → `mat_paint_dgfillboard`）：
 *             源码 `__setDgBoard` 把源对象按**攒**复制：`count = ⌊(len+0.001)/dg_gap⌋`，
 *             每块宽 `len/count`，第 n 块中心 `(n+0.5)·w − len/2`。
 *             一斗三升（`dg_extend == 0`）用小号（高 0.256），其余用普通号（高 0.416）。
 */
function DgFangs({ items, dgGap, smallBoard }: { items: DgFangItem[]; dgGap: number; smallBoard: boolean }) {
  /** 栱垫板按攒切开后逐块合批：每块一幅火焰宝珠、UV 不随长度变，几何材质完全一致 */
  const boardTpl = useSolidAsset(smallBoard ? 'dg_board_s' : 'dg_board')
  const boardMatrices = useMemo(() => {
    const base = SOLID_ASSET_DIM[smallBoard ? 'dg_board_s' : 'dg_board'] ?? SOLID_ASSET_DIM.dg_board
    const out: Matrix4[] = []
    const q = new Quaternion()
    const axisY = new Vector3(0, 1, 0)
    for (const f of items) {
      if (f.kind !== 'board') continue
      // 按攒切开：每块一幅火焰宝珠，和源码 __setDgBoard 的复制逻辑同构
      const count = Math.max(1, Math.floor((f.len + 0.001) / (dgGap || f.len)))
      const w = f.len / count
      const alongY = Math.abs(Math.sin(f.rz)) > 0.5
      for (let n = 0; n < count; n++) {
        const off = (n + 0.5) * w - f.len / 2
        out.push(
          new Matrix4().compose(
            new Vector3(...up(f.x + (alongY ? 0 : off), f.y + (alongY ? off : 0), f.z)),
            q.setFromAxisAngle(axisY, -f.rz),
            new Vector3(w / base[0], f.h / base[1], f.w / base[2]),
          ),
        )
      }
    }
    return out
  }, [items, dgGap, smallBoard])

  const out: React.ReactElement[] = []
  for (const f of items) {
    if (f.kind === 'board') continue // 上面已按资产合批
    // 枋走 Blender 资产（Paint.Fang / Paint.Cloud）；断面按 golden 的 h/w 缩放，
    // 绕 three Y 转 -rz（与原 box 版本 rotation={[0,-f.rz,0]} 一致）。
    out.push(
      <SolidAsset
        key={f.id}
        assetKey={f.kind === 'tiaoyan' ? 'dg_tiaoyan' : 'fang_big'}
        location={[f.x, f.y, f.z]}
        dim={[f.len, f.h, f.w]}
        extraRotY={-f.rz}
        name={`dgf.${f.kind}.${f.id}`}
      />,
    )
  }
  return (
    <group>
      {boardTpl && boardMatrices.length > 0 && (
        <AssetInstanceBatch root={boardTpl} matrices={boardMatrices} name="dgf.board.batch" />
      )}
      {out}
    </group>
  )
}


/**
 * 梁架第一层：挑尖梁 / 抱头梁 / 通檐大梁 + 穿插枋（`core/spec/beam.ts`，docs/38）
 *
 * 断面按源码 `__drawBeam` 的 8 点挤出，不推导、不近似：
 *   梁头上皮 z=0（= 桁中心）、梁头高 = 桁半径 + 檐桁垫板、梁身再高出 offset（桁椀肩）、
 *   45° 肩的水平投影 = 1.5 桁径。
 *
 * 轴序沿用 PrismMesh 那套置换：shape 的 (a=b→z 高, b=u 进深) → three(y, z)，挤出 → x。
 */
const BEAM_COLOR: Record<BeamItem['kind'], string> = {
  // 挑尖梁本来就属于柱头科，跟着斗栱用青绿
  taojian: '#2f5d4a',
  // 抱头梁 / 通檐大梁：无斗栱时源码刷漆，这里用木色
  baotou: '#8a5a35',
  daliang: '#8a5a35',
  baotouliang: '#8a5a35',
  hengliang: '#8a5a35',
  caibujin: '#8a5a35',
}

function BeamMesh({ item }: { item: BeamItem }) {
  const geo = useMemo(() => {
    const pts = beamProfile(item).map(([u, z]) => [z, u] as [number, number])
    let area = 0
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i]
      const [x2, y2] = pts[(i + 1) % pts.length]
      area += x1 * y2 - x2 * y1
    }
    if (area < 0) pts.reverse()

    const shape = new Shape()
    pts.forEach(([a, b], i) => (i === 0 ? shape.moveTo(a, b) : shape.lineTo(a, b)))
    shape.closePath()
    const g = new ExtrudeGeometry(shape, { depth: item.width, bevelEnabled: false, curveSegments: 1 })
    g.applyMatrix4(
      new Matrix4().set(
        0, 0, 1, -item.width / 2,
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 0, 1,
      ),
    )
    g.computeVertexNormals()
    return g
  }, [item])

  useEffect(() => () => geo.dispose(), [geo])

  return (
    <group
      name={`beam.${item.id}`}
      position={up(item.x, item.y, item.z)}
      rotation={[0, -item.rz, 0]}
    >
      <mesh geometry={geo} castShadow receiveShadow>
        <meshStandardMaterial color={BEAM_COLOR[item.kind]} roughness={0.78} />
      </mesh>
    </group>
  )
}

function Ties({ items, ext }: { items: TieItem[]; ext: number }) {
  return (
    <group>
      {items.map((t) => {
        const dx = t.x1 - t.x0
        const dy = t.y1 - t.y0
        const len = Math.hypot(dx, dy) + ext * 2
        const alongX = Math.abs(dx) > Math.abs(dy)
        return (
          <mesh
            key={t.id}
            name={`tie.${t.id}`}
            position={up((t.x0 + t.x1) / 2, (t.y0 + t.y1) / 2, t.z)}
            rotation={[0, alongX ? Math.PI / 2 : 0, 0]}
            castShadow
            receiveShadow
          >
            {/* 长度沿 three z（= Blender y），宽沿 x；沿 x 走的那几根靠 rotation 转 90° */}
            <boxGeometry args={[t.w, t.h, len]} />
            <meshStandardMaterial color="#2c5648" roughness={0.75} />
          </mesh>
        )
      })}
    </group>
  )
}

/* ============================================================================
 * 额枋 / 小额枋：六棱柱几何 + 一根一幅彩画（docs/55）
 *
 * 源码不是用 `Paint.Fang.Big` 那个长方体素材摆的，而是 `utils.drawHexagon`
 * 现拼一根六棱柱（utils.py:893）：
 *   截面是六边形 —— 两端各沿长轴内缩 `offset = 厚 / tan60°`，收成尖棱插进柱子；
 *   再 `addModifierBevel(width=0.04 × DK/0.08, segments=3)` 把所有棱倒圆。
 * 彩画走 `texture.__setFangMat`：按开间长度选 XL/L/M/S 四档图、按明间/次间选
 * 正色/异色，然后 `UvUnwrap(CUBE, scaleToBounds=True)` —— **一根枋铺满一整幅**，
 * 不是按长度重复平铺（图里自带左右箍头）。
 * ==========================================================================*/

/** 倒角宽 `const.BEVEL_EXHIGH`（米），源码再按 `DK / DEFAULT_DK` 缩放 */
const FANG_BEVEL = 0.04

/** 逐角圆角（直线分段近似圆弧，段数与源码 bevel segments 一致） */
function roundedPolygon(pts: Array<[number, number]>, r: number, seg: number): Array<[number, number]> {
  const out: Array<[number, number]> = []
  const n = pts.length
  for (let i = 0; i < n; i++) {
    const P = pts[i]
    const A = pts[(i - 1 + n) % n]
    const B = pts[(i + 1) % n]
    const ux = A[0] - P[0]
    const uy = A[1] - P[1]
    const vx = B[0] - P[0]
    const vy = B[1] - P[1]
    const lu = Math.hypot(ux, uy)
    const lv = Math.hypot(vx, vy)
    if (lu < 1e-9 || lv < 1e-9) {
      out.push(P)
      continue
    }
    const ax = ux / lu
    const ay = uy / lu
    const bx = vx / lv
    const by = vy / lv
    const cosT = Math.max(-1, Math.min(1, ax * bx + ay * by))
    const half = Math.acos(cosT) / 2
    const t = r / Math.tan(half)
    // 切线长超过邻边一半时退化为尖角（极短跨、极小截面时）
    if (!isFinite(t) || t > lu * 0.45 || t > lv * 0.45) {
      out.push(P)
      continue
    }
    const p0: [number, number] = [P[0] + ax * t, P[1] + ay * t]
    const p1: [number, number] = [P[0] + bx * t, P[1] + by * t]
    const mx = ax + bx
    const my = ay + by
    const lm = Math.hypot(mx, my)
    if (lm < 1e-9) {
      out.push(P)
      continue
    }
    const cx = P[0] + (mx / lm) * (r / Math.sin(half))
    const cy = P[1] + (my / lm) * (r / Math.sin(half))
    const a0 = Math.atan2(p0[1] - cy, p0[0] - cx)
    const a1 = Math.atan2(p1[1] - cy, p1[0] - cx)
    let da = a1 - a0
    while (da > Math.PI) da -= 2 * Math.PI
    while (da < -Math.PI) da += 2 * Math.PI
    for (let k = 0; k <= seg; k++) {
      const a = a0 + (da * k) / seg
      const q: [number, number] = [cx + Math.cos(a) * r, cy + Math.sin(a) * r]
      const prev = out[out.length - 1]
      if (prev && Math.hypot(prev[0] - q[0], prev[1] - q[1]) < 1e-7) continue
      out.push(q)
    }
  }
  return out
}

/**
 * 额枋几何：六边形截面（两端削尖）+ 倒圆，长轴 = three X、高 = Y、厚 = Z。
 * `L / T / H` 是 golden 的 dimensions（长、厚、高）。
 */
function fangBeamGeometry(L: number, T: number, H: number, bevel: number): BufferGeometry {
  const off = T / Math.tan(Math.PI / 3) // 源码 offset（沿长轴内缩量）
  const hl = L / 2
  const ht = T / 2
  // ACA 坐标（x 长 / y 厚），截面顺序与 drawHexagon 一致
  const poly: Array<[number, number]> = [
    [-hl, 0],
    [-hl + off, ht],
    [hl - off, ht],
    [hl, 0],
    [hl - off, -ht],
    [-hl + off, -ht],
  ]
  const r = Math.min(bevel, T / 3, H / 3, off / 2)
  const pts = roundedPolygon(poly, r, 3)
  const shape = new Shape()
  shape.moveTo(pts[0][0], pts[0][1])
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1])
  shape.closePath()
  const geo = new ExtrudeGeometry(shape, {
    depth: H,
    bevelEnabled: false,
    steps: 1,
    curveSegments: 1,
  })
  geo.translate(0, 0, -H / 2)
  // ACA(x,y,z) → three(x,z,−y)：交换 y/z 是镜像，绕 X 转 −90° 保持绕序/法线
  geo.rotateX(-Math.PI / 2)

  // 立方体投影 UV（源码 `UvUnwrap(uvType.CUBE, scaleToBounds=True)`）：
  //   正面（±Z，厚面）u 沿长、v 沿高 —— 整幅铺满，箍头正好落在两端柱头；
  //   端头斜面（±X）u 沿厚、v 沿高；顶底面（±Y）u 沿长、v 沿厚。
  const pos = geo.getAttribute('position')
  const nor = geo.getAttribute('normal')
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const nx = Math.abs(nor.getX(i))
    const ny = Math.abs(nor.getY(i))
    const nz = Math.abs(nor.getZ(i))
    let u: number
    let v: number
    if (nz >= nx && nz >= ny) {
      u = (x + hl) / L
      v = (y + H / 2) / H
    } else if (ny >= nx) {
      u = (x + hl) / L
      v = (z + T / 2) / T
    } else {
      u = (z + T / 2) / T
      v = (y + H / 2) / H
    }
    uv[i * 2] = u
    uv[i * 2 + 1] = v
  }
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geo.computeBoundingSphere()
  return geo
}

/** 几何缓存（同跨同断面的枋共用一个 geometry） */
const fangGeoCache = new Map<string, BufferGeometry>()
function fangBeamGeometryCached(L: number, T: number, H: number, bevel: number): BufferGeometry {
  const key = `${L.toFixed(4)}|${T.toFixed(4)}|${H.toFixed(4)}|${bevel.toFixed(4)}`
  let g = fangGeoCache.get(key)
  if (!g) {
    g = fangBeamGeometry(L, T, H, bevel)
    fangGeoCache.set(key, g)
  }
  return g
}

/**
 * 8 张额枋彩画（`Paint.Fang.XL/L/M/S` + 异色四档），从 acaAssets.blend 原图导出：
 * scripts/blender/dump-fang-textures.py → public/textures/fang/。
 * 一张图的高度方向就是枋高（v 0..1 铺满），长度方向整幅（u 0..1 铺满一根）。
 */
const FANG_TEX_KEYS = ['xl', 'l', 'm', 's'] as const
const FANG_TEX_URLS = FANG_TEX_KEYS.flatMap((k) => [
  `/textures/fang/fang_${k}.png`,
  `/textures/fang/fang_${k}_alt.png`,
])

function useFangTextures(): Record<string, Texture> {
  const list = useTexture(FANG_TEX_URLS) as Texture[]
  return useMemo(() => {
    const map: Record<string, Texture> = {}
    list.forEach((t, i) => {
      t.colorSpace = SRGBColorSpace
      t.anisotropy = TEX_ANISOTROPY
      t.needsUpdate = true
      map[`${FANG_TEX_KEYS[Math.floor(i / 2)]}${i % 2 ? '_alt' : ''}`] = t
    })
    return map
  }, [list])
}

/** 材质基座（含皮革法线贴图）取自导出的 fang_big / fang_small glb，只换 map */
function useFangMaterial(kind: 'efang' | 'efang_small'): (slot: FangSlot) => Material | null {
  const { scene } = useGLTF(kind === 'efang' ? SOLID_URLS.fang_big : SOLID_URLS.fang_small)
  const texs = useFangTextures()
  return useMemo(() => {
    let base: Material | undefined
    scene.traverse((o) => {
      const m = o as unknown as Mesh
      if (base || !m.isMesh) return
      base = Array.isArray(m.material) ? m.material[0] : m.material
    })
    if (!base) return () => null
    const cache = new Map<string, Material>()
    const src = base
    return (slot: FangSlot) => {
      const key = `${slot.tex}${slot.alt ? '_alt' : ''}`
      let mat = cache.get(key)
      if (!mat) {
        mat = src.clone()
        const t = texs[key]
        if (t) (mat as unknown as { map: Texture }).map = t
        mat.needsUpdate = true
        cache.set(key, mat)
      }
      return mat
    }
  }, [scene, texs])
}

/** 额枋 / 小额枋 mesh（dim = [长, 厚, 高]，与 golden 一致；几何内部换轴） */
function FangBeamMesh({
  matOf,
  dim,
  location,
  rotation,
  bevel,
  name,
  slot,
}: {
  matOf: (slot: FangSlot) => Material | null
  dim: [number, number, number]
  location: [number, number, number]
  rotation: [number, number, number]
  bevel: number
  name?: string
  slot: FangSlot
}) {
  const geo = fangBeamGeometryCached(dim[0], dim[1], dim[2], bevel)
  const mat = matOf(slot)
  const quat = useMemo(
    () => instanceQuaternion(rotation),
    [rotation[0], rotation[1], rotation[2]],
  )
  if (!mat) return null
  return (
    <mesh
      name={name}
      geometry={geo}
      material={mat}
      position={up(location[0], location[1], location[2])}
      quaternion={quat}
      castShadow
      receiveShadow
    />
  )
}

/**
 * 柱间额枋族（`getEfangData`，docs/46）
 *
 * 两套坐标语义（golden 原样，别混）：
 *   · 额枋 `efang`：`location` 是**绝对坐标**（柱脚系，0 = 台明面）
 *   · 由额垫板 / 小额枋：`location` 是**相对所属额枋中心**的偏移（只有 z 有值，
 *     x/y 恒为 0），朝向也是相对父对象的 —— 必须从父额枋取 x/y 与 rotation。
 *   早期把相对值当绝对值用，垫板/小额枋会全部堆到建筑原点（表现为「没放」）。
 *
 * 额枋 / 小额枋：六棱柱几何（两端削尖）+ 一根一幅彩画（见上文 `fangBeamGeometry`）；
 * 由额垫板源码本就是 `addCube`（方盒），继续走资产。
 */
const Fangs = memo(
  function Fangs({ b }: { b: BData }) {
    const g = useFieldMemo(b, getFloorGrid, SPEC_DEPS.getFloorGrid)
    const items = useFieldMemo(
      b,
      (bb) => getEfangData(bb, g.netX, g.netY),
      SPEC_DEPS.getEfangData,
      [g.netX, g.netY],
    )
    const matOfBig = useFangMaterial('efang')
    const matOfSmall = useFangMaterial('efang_small')
    /** 倒角宽随斗口缩放（源码 `addModifierBevel` 内 `width × DK/DEFAULT_DK`） */
    const bevel = FANG_BEVEL * (b.DK / DEFAULT_DK)
    /** fangID → 额枋（垫板/小额枋的定位与朝向母本） */
    const parent = useMemo(() => {
      const m = new Map<string, FangItem>()
      for (const it of items) if (it.type === 'efang') m.set(it.fangID, it)
      return m
    }, [items])
    if (!items.length) return null
    return (
      <group>
        {items.map((it) => {
          const p = parent.get(it.fangID)
          // 额枋自己就是绝对坐标；其余两件 = 父额枋位置 + 相对偏移
          const base: [number, number, number] =
            it.type === 'efang' || !p
              ? [it.location[0], it.location[1], it.location[2]]
              : [p.location[0], p.location[1], p.location[2] + it.location[2]]
          const [span, depth, height] = it.dimensions
          const rot = it.type === 'efang' ? it.rotation : (p?.rotation ?? it.rotation)
          // 由额垫板：源码 `addCube` 方盒 + 公母草贴图 → 资产 `Plate.Grass`
          if (it.type === 'youedianban') {
            return (
              <SolidAsset
                key={`${it.type}.${it.fangID}`}
                assetKey="youedianban"
                name={`fang.${it.type}.${it.fangID}`}
                location={base}
                dim={[span, height, depth]}
                rotation={rot}
              />
            )
          }
          const slot = it.slot ?? { tex: 'xl' as const, alt: false }
          return (
            <FangBeamMesh
              key={`${it.type}.${it.fangID}`}
              matOf={it.type === 'efang' ? matOfBig : matOfSmall}
              name={`fang.${it.type}.${it.fangID}`}
              // 数据 [长, 厚, 高] → 几何内部把厚换到 three Z、高换到 Y
              dim={[span, depth, height]}
              location={base}
              rotation={rot}
              bevel={bevel}
              slot={slot}
            />
          )
        })}
      </group>
    )
  },
  (a, b) => bEqual(a.b, b.b, SPEC_DEPS.getEfangData),
)

/**
 * 金枋（`getJinfangData`，buildFloor.py:551 `__buildJinFang`）
 *
 * 位置 = 较矮那根柱的柱顶 − HENGFANG_H/2（柱头），水平直梁，`location` 是**绝对坐标**。
 * 尺寸 [长, 厚 3DK−0.01, 高 3.6DK−0.01]（源码注释：做小一圈以免与桁架的金枋打架）。
 *
 * 材质走 `paint_red`（`Paint.Red` 红漆）：源码 `mat.paint(obj, M_FANG_JIN)`，
 * 在 paintStyle='0'（金龙和玺）下映射到 `mat_oilpaint`，**不是**彩画枋 ——
 * 金枋在室内柱头、常被天花遮住，只上红漆。cube 投影每 2m 一幅（见资产注释）。
 */
const Jinfangs = memo(
  function Jinfangs({ b }: { b: BData }) {
    const g = useFieldMemo(b, getFloorGrid, SPEC_DEPS.getFloorGrid)
    const items = useFieldMemo(
      b,
      (bb) => getJinfangData(bb, g.netX, g.netY),
      SPEC_DEPS.getJinfangData,
      [g.netX, g.netY],
    )
    if (!items.length) return null
    return (
      <group>
        {items.map((it) => (
          <SolidAsset
            key={`jinfang.${it.fangID}`}
            assetKey="paint_red"
            name={`jinfang.${it.fangID}`}
            location={it.location}
            // 数据 [长, 厚, 高] → 资产 [长, 高, 厚]
            dim={[it.dimensions[0], it.dimensions[2], it.dimensions[1]]}
            rotation={it.rotation}
          />
        ))}
      </group>
    )
  },
  (a, b) => bEqual(a.b, b.b, SPEC_DEPS.getJinfangData),
)

const Beams = memo(
  function Beams({ b }: { b: BData }) {
    const D = useFieldMemo(b, getBeamData, SPEC_DEPS.getBeamData)
    if (!D.beams.length && !D.ties.length) return null
    return (
      <group>
        {/*
          横梁全部由上方的 `UpperFrame` 统一出（与 golden2 的 dataBeam.getBeamData
          1:1 对齐）；这里的 beams 只留作首层长度 / 朝向 / 挑尖梁 1:1 的数据校验：
            · 挑尖梁 = 柱头科资产自带的那一根（stretchTiaojian）
            · 抱头梁 / 通檐大梁 = UpperFrame 里的 hengliang / baotouliang
        */}
        <Ties items={D.ties} ext={tieEndExtend(b)} />
      </group>
    )
  },
  (a, b) => bEqual(a.b, b.b, SPEC_DEPS.getBeamData),
)

/** 台明/踏跺盒子合批用的单位立方体（尺寸走实例矩阵） */
const UNIT_BOX = new BoxGeometry(1, 1, 1)

/**
 * 资产实例批：把一个 GLB 模板按「部件（几何 + 材质 + 模板内局部矩阵）」拆开，
 * 每个部件建一个 InstancedMesh，把所有摆件矩阵合进去。
 *
 * 旧实现是每件 `<primitive object={tpl.clone(true)} />`：N 件 × 每资产 4~8 个 mesh，
 * 一殿一卷实测雀替 96 + 霸王拳 64 = 160 个独立 mesh、160 次 draw call。
 * 现在每类资产的每个部件只画一次（4~8 次 draw call 画完全部同类构件），
 * 几何与材质仍是资产原样，彩绘贴图、正反面都不变。
 */
function AssetInstanceBatch({
  root,
  matrices,
  name,
}: {
  root: Object3D
  matrices: Matrix4[]
  name: string
}) {
  const parts = useMemo(() => {
    root.updateMatrixWorld(true)
    const inv = root.matrixWorld.clone().invert()
    const out: { geometry: BufferGeometry; material: Material; local: Matrix4 }[] = []
    root.traverse((o) => {
      const m = o as Mesh
      if (!m.isMesh || !m.geometry || !m.material) return
      const local = new Matrix4().multiplyMatrices(inv, m.matrixWorld)
      const mats = Array.isArray(m.material) ? m.material : [m.material]
      for (const material of mats) if (material) out.push({ geometry: m.geometry, material, local })
    })
    return out
  }, [root])
  const split = useMemo(() => splitByHandedness(matrices), [matrices])
  const batches = useMemo(() => {
    const out: { key: string; geometry: BufferGeometry; material: Material; matrices: Matrix4[] }[] = []
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]
      const proper = split.proper.map((m) => new Matrix4().multiplyMatrices(m, p.local))
      if (proper.length) out.push({ key: `${i}p`, geometry: p.geometry, material: p.material, matrices: proper })
      if (split.mirrored.length) {
        const mirrored = split.mirrored.map((m) => new Matrix4().multiplyMatrices(m, p.local))
        out.push({ key: `${i}m`, geometry: mirrorGeometryX(p.geometry), material: p.material, matrices: mirrored })
      }
    }
    return out
  }, [parts, split])
  return (
    <>
      {batches.map((b) => (
        <TileBatch
          key={b.key}
          name={`${name}.${b.key}`}
          geometry={b.geometry}
          material={b.material}
          matrices={b.matrices}
        />
      ))}
    </>
  )
}

/* ============================================================================
 * 霸王拳（`getBawangquanData`，docs/46）
 *
 * 资产 `public/models/bawangquan.glb`（scripts/export-asset.py Paint.Bawangquan）：
 * 原点在**顶面中心**、几何向下 0.384（= 资产 dk 下的高），长轴沿局部 X。
 * 数据尺寸 = [长 1D, 厚 0.5D, 高 0.8D]（D = 檐柱径 6DK）。
 * ========================================================================== */
const BAWANGQUAN_URL = '/models/bawangquan.glb'
useGLTF.preload(BAWANGQUAN_URL)
/** 资产在 glTF 空间的原始尺寸（导出后实测） */
const BAWANGQUAN_ASSET_DIM: [number, number, number] = [0.5, 0.384, 0.28]

const Bawangquans = memo(
  function Bawangquans({ b }: { b: BData }) {
    const g = useFieldMemo(b, getFloorGrid, SPEC_DEPS.getFloorGrid)
    const items = useFieldMemo(
      b,
      (bb) => getBawangquanData(bb, g.netX, g.netY),
      SPEC_DEPS.getBawangquanData,
      [g.netX, g.netY],
    )
    const { scene } = useGLTF(BAWANGQUAN_URL)
    const tpl = useMemo(() => {
      const o = scene.clone(true)
      prepareAsset(o)
      return o
    }, [scene])
    const matrices = useMemo(
      () =>
        items.map((it) =>
          new Matrix4().compose(
            new Vector3(...up(it.location[0], it.location[1], it.location[2])),
            new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -it.rotation[2]),
            new Vector3(
              it.dimensions[0] / BAWANGQUAN_ASSET_DIM[0],
              it.dimensions[2] / BAWANGQUAN_ASSET_DIM[1],
              it.dimensions[1] / BAWANGQUAN_ASSET_DIM[2],
            ),
          ),
        ),
      [items],
    )
    if (!items.length) return null
    return <AssetInstanceBatch root={tpl} matrices={matrices} name="bwq.batch" />
  },
  (a, b) => bEqual(a.b, b.b, SPEC_DEPS.getBawangquanData),
)

/* ============================================================================
 * 雀替（`getQuetiData`，docs/46）
 *
 * 资产 `public/models/queti.glb`（scripts/export-queti.py）里有三个节点：
 * queti-short / queti-mid / queti-long，原点在**柱中心**、局部 −X 向开间内伸出、
 * 竖向 0 → −6DK，内侧的 `雀替插斗` 已烘在一起。
 * 每个开间两件（两端柱各一件），朝向由 spec 的 Blender Rz 给出。
 * ========================================================================== */
const QUETI_URL = '/models/queti.glb'
useGLTF.preload(QUETI_URL)

const Queti = memo(
  function Queti({ b }: { b: BData }) {
    const g = useFieldMemo(b, getFloorGrid, SPEC_DEPS.getFloorGrid)
    const items = useFieldMemo(
      b,
      (bb) => getQuetiData(bb, g.netX, g.netY),
      SPEC_DEPS.getQuetiData,
      [g.netX, g.netY],
    )
    const { scene } = useGLTF(QUETI_URL)
    // 三个变体各取一次母本（材质/贴图共享），实例再 clone
    const tpl = useMemo(() => {
      const m: Partial<Record<QuetiItem['variant'], Object3D>> = {}
      for (const v of ['short', 'mid', 'long'] as const) {
        const n = scene.getObjectByName(quetiNodeName(v))
        if (n) {
          prepareAsset(n)
          m[v] = n
        }
      }
      return m
    }, [scene])
    // 三个变体各自合批（不同几何），每个变体一组实例矩阵
    const groups = useMemo(() => {
      const g: Record<string, Matrix4[]> = {}
      for (const it of items) {
        ;(g[it.variant] ??= []).push(
          new Matrix4().compose(
            new Vector3(...up(it.location[0], it.location[1], it.location[2])),
            new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -it.rotation[2]),
            new Vector3(...it.scale),
          ),
        )
      }
      return g
    }, [items])
    if (!items.length) return null
    return (
      <>
        {Object.entries(groups).map(([variant, matrices]) => {
          const node = tpl[variant as QuetiItem['variant']]
          if (!node) return null
          return <AssetInstanceBatch key={variant} root={node} matrices={matrices} name={`queti.${variant}.batch`} />
        })}
      </>
    )
  },
  (a, b) => bEqual(a.b, b.b, SPEC_DEPS.getQuetiData),
)

/** 上层梁架的盒体构件（蜀柱 / 角背 / 趴梁 / 坨墩 / 太平梁） */
const FRAME_BOX_COLOR: Record<FrameBoxItem['type'], string> = {
  shuzhu: '#8a5a35',
  jiaobei: '#7a5030',
  tuodun: '#8a5a35',
  safebeam: '#8a5a35',
  gabelbeam: '#8a5a35',
}

function FrameBoxes({ items }: { items: FrameBoxItem[] }) {
  return (
    <group>
      {items.flatMap((it) => {
        // mirror 是源码相对梁架根节点的镜像标志；y=0 的脊部件不产生第二份
        const xs = it.mirror[0] && Math.abs(it.x) > 1e-9 ? [-Math.abs(it.x), Math.abs(it.x)] : [it.x]
        const ys = it.mirror[1] && Math.abs(it.y) > 1e-9 ? [-Math.abs(it.y), Math.abs(it.y)] : [it.y]
        return xs.flatMap((x, ix) => ys.map((y, iy) => (
          // 不消费 it.rotZ：golden 里只有趴梁 gabelbeam 带 rotation[2]=π/2，
          // 但源码 __drawGabelBeam 是 addCube(location, dimension) 且不传 rotation，
          // dimensions[0] 已经是「山面檩 x − 内侧梁架 x」的面阔长度。
          // 若照 rotZ 再转 90°，趴梁会从面阔方向变成进深方向（见 docs/39 §4）。
          <mesh
            key={`${it.id}.${ix}.${iy}`}
            name={`frame.${it.id}`}
            position={up(x, y, it.z)}
            castShadow
            receiveShadow
          >
            {/* three 的 y 是高，Blender 的 y 变成 three 的 z */}
            <boxGeometry args={[it.dim[0], it.dim[2], it.dim[1]]} />
            <meshStandardMaterial color={FRAME_BOX_COLOR[it.type]} roughness={0.82} />
          </mesh>
        )))
      })}
    </group>
  )
}

/** `dataBeam.getBeamData` 的完整落地：横梁 + 蜀柱 / 角背 / 趴梁 / 太平梁 */
const UpperFrame = memo(
  function UpperFrame({ b }: { b: BData }) {
    const D = useFieldMemo(b, getUpperFrameData, SPEC_DEPS.getUpperFrameData)
    if (!D.beams.length && !D.boxes.length) return null
    return (
      <group>
        {D.beams.map((it) => <BeamMesh key={it.id} item={it} />)}
        <FrameBoxes items={D.boxes} />
      </group>
    )
  },
  (a, b) => bEqual(a.b, b.b, SPEC_DEPS.getUpperFrameData),
)

const DougongLayer = memo(
  function DougongLayer({ b }: { b: BData }) {
    const L = useFieldMemo(b, getDougongLayout, SPEC_DEPS.getDougongLayout)
    const F = useFieldMemo(b, getDgFangData, SPEC_DEPS.getDgFangData)
    const style = dgStyleOf(b.dg_style)
    /**
     * 平坐（rs=9）的斗栱在源码里是**专用资产**（`dg_balcony_corner/pillar/fillgap`），
     * 比屋面斗栱矮一层；本工程只有屋面那套，直接复用会让顶层两件枋
     * （井口枋 / 正心枋.上）比楼板面高 1DK、从楼板上戳出来。
     * 这里按「顶面高于楼板面的一律不画」收口 —— 平坐枋本来就止于楼板。
     */
    const deckTopRel =
      b.roof_style === 9 ? roofOrigin(b) + 2 * b.DK - (b.platform_height + b.pillar_height) : Infinity
    const fangItems = F.items.filter((it) => it.z + it.h / 2 <= deckTopRel + 1e-6)
    const byKind = (k: DgAssetKind) => L.items.filter((i) => i.kind === k)
    /** 平坐四角照样有角科，只是换成 `balcony-corner-*.glb` 的矮资产 */
    const balcony = b.roof_style === 9
    const corner = byKind('corner')
    const pillar = byKind('pillar')
    const fillgap = byKind('fillgap')
    if (!L.items.length && !L.pingbanfang.length) return null
    return (
      <group>
        {/* 平板枋在柱顶 [0, 2DK]，斗栱坐在它上面（baseZ） */}
        <Pingbanfangs items={L.pingbanfang} />
        <Suspense fallback={null}>
          {corner.length > 0 && (
            <DgKindLayer
              kind="corner"
              style={style}
              items={corner}
              scale={b.dg_scale}
              baseZ={L.baseZ}
              balcony={balcony}
            />
          )}
          {/*
            柱头科走**专用资产**（`pillar-*.glb`）。导出时按 `BeamEnd` 顶点组
            把烘死在 mesh 里的挑尖梁整块摘掉（scripts/blender/dg_beam.py），
            只剩斗栱本体；梁由梁架层 `core/spec/beam.ts` 按建筑现算。
          */}
          {pillar.length > 0 && (
            <DgKindLayer
              kind="pillar"
              style={style}
              items={pillar}
              scale={b.dg_scale}
              baseZ={L.baseZ}
              balcony={balcony}
            />
          )}
          {fillgap.length > 0 && (
            <DgKindLayer
              kind="fillgap"
              style={style}
              items={fillgap}
              scale={b.dg_scale}
              baseZ={L.baseZ}
              balcony={balcony}
            />
          )}
        </Suspense>
        {/* 枋子夹在斗栱之间，把散落的朵连成整体 */}
        <DgFangs
          items={fangItems}
          dgGap={layoutGap(b)}
          smallBoard={resolveDougong(b).extend <= 1e-9}
        />
      </group>
    )
  },
  (a, b) =>
    bEqual(
      a.b,
      b.b,
      mergeDeps(SPEC_DEPS.getDougongLayout, SPEC_DEPS.getDgFangData, ['dg_scale', 'dg_style', 'roof_style']),
    ),
)

/**
 * 勾连搭 / 抱厦裁剪组 —— 用 three 的裁剪平面代替源码的布尔求交。
 *
 * 两种组合方式（见 `spec/splice.ts` 的 `ClipRegion`）：
 *  · `union`     —— 每个面各裁一半（勾连搭）；
 *  · `intersect` —— 只裁掉同时落在所有面负侧的部分，等价于「矩形范围内挖掉」
 *                  （四出抱厦面条屋、源码里的 bool 棱柱/立方体）。
 *     three 的 `Material.clipIntersection` 就是第二种语义，一个材质只能取一种，
 *    所以同一实例的两类裁剪必须分到不同构件组上（屋面组 / 整栋组各包一层）。
 *
 * 材质必须**逐个 clone**：GLB 资产在 useGLTF 缓存里共享材质，
 * 直接改会连带裁掉别的建筑。
 */
function ClipGroup({ cuts, children }: { cuts: ClipRegion[]; children: ReactNode }) {
  const ref = useRef<Group>(null)
  const { gl } = useThree()
  const mode: ClipRegion['mode'] = cuts.some((c) => c.mode === 'intersect') ? 'intersect' : 'union'
  const planes = useMemo(
    () =>
      cuts
        .flatMap((c) => c.planes)
        .map((p) => new Plane(new Vector3(p.n[0], p.n[1], p.n[2]), p.d)),
    [cuts],
  )
  const key =
    mode +
    '|' +
    cuts
      .map((c) => c.planes.map((p) => `${p.n.join(',')},${p.d.toFixed(4)}`).join(';'))
      .join('|')

  useEffect(() => {
    gl.localClippingEnabled = true
  }, [gl])

  // 资产异步落地（Suspense）后才需要补挂裁剪面。改为按「场景结构 + 裁剪签名」
  // 触发：静止时每帧只比一个字符串，不再每 8 帧扫全子树、反复 clone 材质。
  const sig = useRef('')
  useFrame(() => {
    const root = ref.current
    if (!root) return
    const s = `${key}|${gl.info.memory.geometries}|${gl.info.memory.textures}|${root.children.length}`
    if (s === sig.current) return
    sig.current = s
    root.traverse((o) => {
      const mesh = o as Mesh
      if (!(mesh as unknown as { isMesh?: boolean }).isMesh || !mesh.material) return
      const apply = (m: Material): Material => {
        if ((m as Material & { userData: { spliceKey?: string } }).userData.spliceKey === key) return m
        const c = m.clone() as Material & { userData: { spliceKey?: string } }
        c.clippingPlanes = planes
        c.clipIntersection = mode === 'intersect'
        c.clipShadows = true
        c.userData.spliceKey = key
        return c
      }
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map(apply)
      } else {
        mesh.material = apply(mesh.material)
      }
    })
  })

  return <group ref={ref}>{children}</group>
}

/**
 * 裁剪组（着色器版）—— 直接把裁剪逻辑塞进 fragment shader。
 *
 * 为什么不用 three 的 `clippingPlanes`：它一个材质只能挂**一套**平面 + 一个
 * `clipIntersection` 开关，而抱厦拼接要的是**若干个互不相交的三维楔形**
 * （抱厦带 ∩ 主檐以内 ∩ 高于主檐屋面），一次要 6~10 组，且每组是「落在里面才丢」。
 * 这里把每组写成 `if (n1·p+c1>0 && n2·p+c2>0 && …) discard;`，平面系数直接烘成字面量，
 * 每个材质一套 `customProgramCacheKey`，不需要 uniform。
 *
 * 多层嵌套（`base` 组 + `roof` 组 + 整栋组）时把代码**拼接**起来：
 * 同一 mesh 可能被外层和内层各包一次，后包的那次会把前一次的 `onBeforeCompile`
 * 覆盖掉，所以累积到 `userData.acaSpliceCode` 里一起注入。
 */
function SpliceGroup({ cuts, children }: { cuts: ClipRegion[]; children: ReactNode }) {
  const ref = useRef<Group>(null)
  const { gl } = useThree()
  const code = useMemo(() => {
    const f = (v: number) => (Math.abs(v) < 1e-6 ? '0.0' : v.toFixed(5))
    const out: string[] = []
    for (const r of cuts) {
      const conds = r.planes.map(
        (p) =>
          `dot(vAcaW, vec3(${f(p.n[0])}, ${f(p.n[1])}, ${f(p.n[2])})) + ${f(p.d)} > 0.0`,
      )
      if (!conds.length) continue
      if (r.mode === 'union') out.push(...conds.map((c) => `if (${c}) discard;`))
      else out.push(`if (${conds.join(' && ')}) discard;`)
    }
    return out.join('\n  ')
  }, [cuts])

  // 资产异步落地后才需要补挂，按「裁剪代码 + 场景结构」签名触发，静止时零遍历
  const sig = useRef('')
  useFrame(() => {
    const root = ref.current
    if (!root || !code) return
    const s = `${code}|${gl.info.memory.geometries}|${gl.info.memory.textures}|${root.children.length}`
    if (s === sig.current) return
    sig.current = s
    root.traverse((o) => {
      const mesh = o as Mesh
      if (!(mesh as unknown as { isMesh?: boolean }).isMesh || !mesh.material) return
      const apply = (m: Material): Material => {
        const meta = m as Material & { userData: { acaSpliceCode?: string } }
        const merged = meta.userData.acaSpliceCode
          ? `${meta.userData.acaSpliceCode}\n  ${code}`
          : code
        if (meta.userData.acaSpliceCode === merged && meta.userData.acaSpliceCode) return m
        const c = m.clone() as Material & { userData: { acaSpliceCode?: string } }
        c.userData.acaSpliceCode = merged
        c.onBeforeCompile = (shader) => {
          shader.vertexShader =
            'varying vec3 vAcaW;\n' +
            shader.vertexShader.replace(
              '#include <project_vertex>',
              '#include <project_vertex>\n  vAcaW = (modelMatrix * vec4(transformed, 1.0)).xyz;',
            )
          shader.fragmentShader =
            'varying vec3 vAcaW;\n' +
            shader.fragmentShader.replace(
              '#include <clipping_planes_fragment>',
              `#include <clipping_planes_fragment>\n  ${merged}`,
            )
        }
        c.customProgramCacheKey = () => merged
        c.needsUpdate = true
        return c
      }
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map(apply)
      } else {
        mesh.material = apply(mesh.material)
      }
    })
  })

  return <group ref={ref}>{children}</group>
}

/**
 * 有裁剪就包一层。
 *
 * 只有「单刀 / 单个矩形」这类 **union** 区域继续走 three 自带的 clippingPlanes
 * （A/B 逐像素验证过的那套），楔形 / 多矩形（`intersect`）才走 `SpliceGroup`：
 * 后者一个材质只能挂一套平面，表达不了「多个互不相交的凸区域」。
 * 两条路径不混用 —— 每个组合只会有其中一类区域。
 */
function ClipWrap({ cuts, children }: { cuts: ClipRegion[]; children: ReactNode }) {
  if (!cuts.length) return <>{children}</>
  const onlyUnion = cuts.every((c) => c.mode === 'union')
  return onlyUnion ? <ClipGroup cuts={cuts}>{children}</ClipGroup> : <SpliceGroup cuts={cuts}>{children}</SpliceGroup>
}

const PillarGrid = memo(
  function PillarGrid({
    b,
    netX,
    netY,
    onPick,
    picked,
  }: {
    b: BData
    netX?: number[]
    netY?: number[]
    /** 点选柱位（踏跺交互用） */
    onPick?: (id: string) => void
    /** 已选中的柱位 ID */
    picked?: string[]
  }) {
  const g = useFieldMemo(b, getFloorGrid, SPEC_DEPS.getFloorGrid)
  const xs = netX ?? g.netX
  const ys = netY ?? g.netY
  // 真实柱件（diff:pillar 59/59）：柱身 / 柱顶石 / 垂花柱 / 预留柱
  const pillars = useFieldMemo(b, (bb) => getPillarData(bb, xs, ys), SPEC_DEPS.getPillarData, [xs, ys])
  // 柱顶石是父柱的子对象：location 为相对父柱的局部坐标，需叠加父柱底位置
  const pillarBase = useMemo(() => {
    const m = new Map<string, [number, number, number]>()
    for (const it of pillars) {
      if (it.type === 'pillar' && it.pillarID) m.set(it.pillarID, it.location)
    }
    return m
  }, [pillars])
  /** 柱顶石位置（父柱底 + 局部偏移）+ 柱础缩放所需的柱径 */
  const bases = useMemo<BaseItem[]>(() => {
    const out: BaseItem[] = []
    for (const it of pillars) {
      if (it.type !== 'zhuding') continue
      const p = it.parentPillarID ? pillarBase.get(it.parentPillarID) : undefined
      const pz = p?.[2] ?? 0
      out.push({
        x: (p?.[0] ?? 0) + it.location[0],
        y: (p?.[1] ?? 0) + it.location[1],
        pillarZ: pz,
        stoneZ: pz + it.location[2],
        dim: it.dimensions,
        pd: b.pillar_diameter,
      })
    }
    return out
  }, [pillars, pillarBase, b.pillar_diameter])
  /** 柱身（资产版）：只取真柱；垂花柱 dim.z=0，由 GN 资产单独处理 */
  const bodies = useMemo<BodyItem[]>(() => {
    const out: BodyItem[] = []
    for (const it of pillars) {
      if (it.type !== 'pillar') continue
      const D = it.dimensions
      if (!(D[2] > 0)) continue
      out.push({ id: it.pillarID ?? '', x: it.location[0], y: it.location[1], z: it.location[2], dim: D })
    }
    return out
  }, [pillars])
  /** 垂花柱（资产版）：数据层 dim.z=0、location.z=柱顶标高 */
  const hangers = useMemo<HangingItem[]>(
    () =>
      pillars
        .filter((it) => it.type === 'chuihua')
        .map((it, i) => ({
          key: `hp${i}`,
          x: it.location[0],
          y: it.location[1],
          top: it.location[2],
          pd: it.dimensions[0],
          headDrop: hangingHeadDrop(b, it.dimensions[0]),
        })),
    [pillars],
  )
  const pickedSet = useMemo(() => new Set(picked ?? []), [picked])
  const marked = useMemo(() => bodies.filter((it) => pickedSet.has(it.id)), [bodies, pickedSet])
  return (
    <group>
      {bases.length > 0 && (
        <Suspense fallback={<ProceduralBases items={bases} />}>
          <PillarBases items={bases} />
        </Suspense>
      )}
      {bodies.length > 0 && (
        <Suspense fallback={<ProceduralBodies items={bodies} />}>
          <PillarBodies items={bodies} onPick={onPick} />
        </Suspense>
      )}
      {hangers.length > 0 && (
        <Suspense fallback={null}>
          <HangingPillars items={hangers} />
        </Suspense>
      )}
      {/* 点选高亮：柱脚 + 柱顶各一圈黄环（比套一层筒更醒目，也不遮柱身贴图） */}
      {marked.map((it) => (
        <group key={`mark-${it.id}`} name={`mark.${it.id}`}>
          {[it.z + 0.02, it.z + it.dim[2] - 0.02].map((y, k) => (
            <mesh key={k} position={up(it.x, it.y, y)} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
              <ringGeometry args={[it.dim[0] * 0.62, it.dim[0] * 1.05, 28]} />
              <meshBasicMaterial
                color="#ffcc33"
                side={DoubleSide}
                transparent
                opacity={0.95}
                depthWrite={false}
              />
            </mesh>
          ))}
        </group>
      ))}
      {pillars.map((it, i) => {
        const L = it.location
        const D = it.dimensions
        // 柱顶石统一由 PillarBases 渲染（资产版）
        if (it.type === 'zhuding') return null
        if (it.type === 'pillar_reserve') {
          return (
            <mesh key={`rs${i}`} position={up(L[0], L[1], L[2])}>
              <boxGeometry args={[D[0], D[2], D[1]]} />
              <meshStandardMaterial color="#7c8b96" roughness={0.9} transparent opacity={0.5} />
            </mesh>
          )
        }
        // 垂花柱：由 HangingPillars（资产）渲染
        if (it.type === 'chuihua') return null
        // 普通柱：由 PillarBodies（资产）渲染，带红漆贴图与柱头彩画
        return null
      })}
      {/* 柱网轴线 */}
      {ys.map((y, i) => (
        <Line
          key={`h${i}`}
          points={[
            [xs[0], 0.01, y],
            [xs[xs.length - 1], 0.01, y],
          ]}
          color="#7c8b96"
          lineWidth={1}
        />
      ))}
      {xs.map((x, i) => (
        <Line
          key={`v${i}`}
          points={[
            [x, 0.01, ys[0]],
            [x, 0.01, ys[ys.length - 1]],
          ]}
          color="#7c8b96"
          lineWidth={1}
        />
      ))}
    </group>
  )
  },
  (prev, next) =>
    bEqual(prev.b, next.b, SPEC_DEPS.getPillarData) &&
    prev.netX === next.netX &&
    prev.netY === next.netY &&
    prev.onPick === next.onPick &&
    prev.picked === next.picked,
)

function CameraRig({ view }: { view: { camera: [number, number, number]; target: [number, number, number] } }) {
  const { camera, gl, controls, scene } = useThree()
  useEffect(() => {
    // 组合样例切换后重新取景；OrbitControls 也要同步目标点
    camera.position.set(...view.camera)
    camera.lookAt(...view.target)
    const c = controls as { target?: Vector3; update?: () => void } | null
    if (c?.target) {
      c.target.set(...view.target)
      c.update?.()
    }
    // 供截图脚本 / 增量更新验证读取场景对象（controls 供近景取景用）
    ;(window as unknown as { __aca: unknown }).__aca = { camera, gl, scene, controls }
  }, [camera, gl, controls, scene, view])
  return null
}

/**
 * 椽件骨架（`core/spec/rafter.ts` 的真实输出）
 *
 * 每件按 location / rotation / dimensions 还原成线段，再按 `array` 沿局部 +Y 复制。
 * 旋转约定：基轴沿局部 X，`rotation = [0, θ, π/2]`，于是
 *   · 轴向  a = (0, cosθ, −sinθ)           → 世界坐标下沿 Y 下斜
 *   · 阵列 局部 +Y → 世界 −X（Rz(π/2)）    → 实际沿 +X 铺开，步长 = |offset.y|
 * `mirror_axis = [true, true, false]` 表示沿 X、Y 各镜像一次（Z 不镜像），
 * 所以最终是四个象限对称铺满 —— 之前只做了 Y 镜像，X 左半边是空的。
 */
const RAFTER_STYLE: Record<string, { color: string; w: number }> = {
  rafter_yan: { color: '#b8862f', w: 2 },
  rafter_hua: { color: '#9a3b2c', w: 1.6 },
  rafter_ji: { color: '#7a2f22', w: 1.6 },
  rafter_fly: { color: '#2f5d7c', w: 1.4 },
  lkm: { color: '#6b4a1e', w: 2.4 },
  dly: { color: '#3f2c12', w: 3 },
  // T4 第二轮新增：山花 / 由戗 / 老角梁 / 仔角梁 / 罗锅椽
  rafter_tympanum: { color: '#5b6b74', w: 1.2 },
  youqiang: { color: '#7a3f6d', w: 3.2 },
  jiaoliang: { color: '#8c2f1f', w: 4 },
  jiaoliang_child: { color: '#c05a34', w: 4 },
  rafter_curve: { color: '#a0522d', w: 2.6 },
  // T5：翼角椽（沿角梁散开、椽头落在翼角线上）
  corner_rafter: { color: '#d08a2a', w: 2.2 },
  // 翼角定位线（非实体件，仅示意四角的翼角曲线）
  corner_rafter_curve: { color: '#e0703a', w: 1.6 },
  // 翼角飞椽定位线（比翼角线更靠檐外）
  corner_flyrafter_curve: { color: '#e8b45a', w: 1.4 },
  // 翼角飞椽本体（vectors 局部五点折线）
  corner_flyrafter: { color: '#c98a3a', w: 2.0 },
}

// 椽件组件涉及檩位 + 檐椽 + 翼角三段依赖的并集
const RAFT_DEPS = mergeDeps(SPEC_DEPS.getPurlinPos, SPEC_DEPS.getRafterData, SPEC_DEPS.getCornerRafterData)

/** 椽件实体断面：圆椽（radius）或方木（section = [进深, 高]） */
type RafterSection = { round: boolean; radius: number; section: [number, number] }
/**
 * 一根椽件实体（three 坐标折线，1 段=直线件，多段=折线件）；assetKey 为资产化替换用。
 * extrudeY>0 表示 pts 是一个闭合截面轮廓（X-Z 平面），沿 three Y 挤出该厚度——
 * 用于翼角飞椽：源码 vectors 是 5 点截面轮廓沿 Y 挤出的一根扭向椽，不是折线主轴。
 */
type RafterSolid = { pts: Triple3[]; color: string; shape: RafterSection; assetKey?: string; extrudeY?: number }
/** 非实体定位线（翼角曲线，pyd 侧无 loc/rot/dim） */
type RafterGuide = { pts: Triple3[]; color: string; w: number }

/** 由 RafterItem 推断实体断面口径（单位米） */
function rafterSectionOf(it: RafterItem, dk: number): RafterSection {
  // 罗锅椽：bevel 曲线，深度即椽半径
  if (it.type === 'rafter_curve') {
    const r = it.bevel_depth ?? 0.05
    return { round: true, radius: r, section: [2 * r, 2 * r] }
  }
  // 飞椽是**方椽**：golden 的 rafter_fly 无 radius、断面 0.12×0.12 见方。
  // 数据层为兼容檐椽口径多带了一个 radius:0.06，这里必须优先特判，
  // 否则会被下面的 radius 分支误判成圆椽。
  if (it.type === 'rafter_fly') {
    const d1 = it.dimensions[1] || 1.5 * dk
    const d2 = it.dimensions[2] || 1.5 * dk
    return { round: false, radius: 0, section: [d1, d2] }
  }
  // 翼角椽本体：截面 1.5DK 见方；DK 由 radius 反推（corner_rafter 带 radius）
  if (it.radius) {
    return { round: true, radius: it.radius, section: [2 * it.radius, 2 * it.radius] }
  }
  if (it.type === 'corner_flyrafter') {
    // golden 无 dimensions，飞椽断面固定 1.5DK×1.5DK
    const f = 1.5 * dk
    return { round: false, radius: 0, section: [f, f] }
  }
  // 方木：里口木 / 大连檐 / 角梁 / 由戗 —— dimensions[1]×[2] 是进深×高
  const d1 = it.dimensions[1] || 0.15
  const d2 = it.dimensions[2] || 0.2
  return { round: false, radius: 0, section: [d1, d2] }
}

/**
 * 按 RafterBisect 的竖直裁平面把一段椽裁成保留的那一截（或直接丢弃）。
 *
 * 平面由 pStart→pEnd 的 XY 投影定义：源码 utils.addBisect(direction='Z') 取
 *   n = rotZ90(pEnd−pStart) 并归一化，平面过 pCut；
 *   clear_outer=true 删「法线正侧」、clear_inner=true 删「法线负侧」。
 * 裁完在由戗处留 1.5DK 让位（FB/LR 相向各让一次，合起来 = 角梁厚 3DK）。
 *
 * 用带符号距离 d(P)=dot(P−pCut, n)：
 *   clear_outer → 保留 d<=0；clear_inner → 保留 d>=0。
 * 对线段 [a,b] 求 d 异号时插值得交点，只留保留侧那一端。
 */
function clipSegmentByBisect(
  a: Triple3,
  b: Triple3,
  bis: RafterBisect,
): Triple3[] | null {
  const dx = bis.pEnd[0] - bis.pStart[0]
  const dy = bis.pEnd[1] - bis.pStart[1]
  const nl = Math.hypot(dx, dy)
  if (nl < 1e-12) return [a, b]
  // rotZ90: (dx, dy) → (-dy, dx)
  const nx = -dy / nl
  const ny = dx / nl
  const d = (p: Triple3) => (p[0] - bis.pCut[0]) * nx + (p[1] - bis.pCut[1]) * ny
  const da = d(a)
  const db = d(b)
  // clear_outer 删正侧(留 d<=0)；clear_inner 删负侧(留 d>=0)
  const keep = (v: number) => (bis.clear_outer ? v <= 1e-9 : bis.clear_inner ? v >= -1e-9 : true)
  const ka = keep(da)
  const kb = keep(db)
  if (ka && kb) return [a, b]
  if (!ka && !kb) return null
  const denom = da - db
  if (Math.abs(denom) < 1e-12) return null
  const t = da / denom
  const cut: Triple3 = [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ]
  return ka ? [a, cut] : [cut, b]
}

/**
 * 把 RafterItem.vectors（相对 location 的局部点，已套 setOrigin/changeOriginRotation）
 * 按 rotation=[0,ry,rz]（rx=0）还原到世界坐标。R = Rz·Ry。
 * 翼角飞椽与仔角梁共用这套还原。
 */
function vectorsToWorld(it: RafterItem): Triple3[] {
  const ry = it.rotation[1], rz = it.rotation[2]
  const cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz)
  const Xc: Triple3 = [cz * cy, sz * cy, -sy]
  const Yc: Triple3 = [-sz, cz, 0]
  const Zc: Triple3 = [cz * sy, sz * sy, cy]
  const o = it.location
  return (it.vectors ?? []).map((v): Triple3 => [
    o[0] + Xc[0] * v[0] + Yc[0] * v[1] + Zc[0] * v[2],
    o[1] + Xc[1] * v[0] + Yc[1] * v[1] + Zc[1] * v[2],
    o[2] + Xc[2] * v[0] + Yc[2] * v[1] + Zc[2] * v[2],
  ])
}

/**
 * 程序化方木的朝向：长轴（局部 Y=len）对齐 dir，且让截面的"高"轴（局部 Z=d2=dimensions[2]）
 * 尽量朝世界竖直。boxGeometry=[d1,len,d2] 中 d1=dimensions[1]=进深、d2=dimensions[2]=高。
 * 不能用 setFromUnitVectors(Y,dir) 的最短弧——它的 roll 任意，会让两山方向的大连檐
 * （进深 1.5dk×高 3dk）整根竖起来。这里用 Gram-Schmidt 显式构造右手基 (bx,t,bz)，
 * 令 bz≈竖直、bx≈水平进深。
 */
function boxQuaternionUpright(dir: Vector3): Quaternion {
  const t = dir.clone().normalize()
  const up = new Vector3(0, 1, 0)
  let bz = up.clone().addScaledVector(t, -up.dot(t))
  if (bz.lengthSq() < 1e-8) bz = new Vector3(0, 0, 1).addScaledVector(t, -t.z)
  bz.normalize()
  const bx = new Vector3().crossVectors(t, bz).normalize()
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(bx, t, bz))
}

/**
 * 仔角梁挤出体的贴图预处理（docs/47）——「用 Blender 资产」在这里只能借的材质。
 *
 * 源资产 `Paint.samll-corner-rafter`（导出为 cornerbeam_s.glb）实测只是个
 * 1 × 0.36 × 0.24 的方盒：5 面 `Paint.Green.Dark` + **底面** `Paint.samll-corner-rafter`
 * （Corner Dragon.png 72×170 转角龙）。源码 `__drawCornerBeamChild` 并没有引用它，
 * 仔角梁是 vectors 现拼的变截面（尾方、头斜切起翘），方盒套不上。
 *
 * 于是几何仍按 golden vectors 挤出，这里把资产/源码的口径搬过来（`__setCCB` texture.py:1119）：
 *   · 底面（法线·(0,0,-1) > 0.5）→ slot1 转角龙；其余 → slot0 深绿漆
 *   · UV 用 cube projection，`cubesize = 仔角梁宽（=3DK）`、`correctAspect=False`
 *     → u/v 同一密度 1/3DK（0.24 时即 1/0.24），底宽正好一幅图
 *   · 投影基用**面内正交基**：u 沿梁长、v = n×u；仔角梁平面 45° 斜置，
 *     按世界 x/z 立方投影会把龙纹斜切、密度 ×√2。
 */

/** 轮廓点里相距最远的两点连线 ≈ 梁长轴（不依赖 vectors 的排列顺序） */
function longestAxis(P: Vector3[]): Vector3 {
  let best = new Vector3(1, 0, 0)
  let d2 = -1
  for (let i = 0; i < P.length; i++) {
    for (let j = i + 1; j < P.length; j++) {
      const d = new Vector3().subVectors(P[j], P[i])
      const l = d.lengthSq()
      if (l > d2) {
        d2 = l
        best = d
      }
    }
  }
  return best.normalize()
}

function dressJiaoliangGeometry(geo: BufferGeometry, P: Vector3[], cubesize: number): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone()
  const pos = g.getAttribute('position')
  const uv = new Float32Array(pos.count * 2)
  const A = longestAxis(P)
  // 源码 __setCCB：cubesize = 仔角梁宽（=3DK），correctAspect=False → u/v 同一密度
  const dens = 1 / Math.max(cubesize, 1e-6)
  const a = new Vector3()
  const b = new Vector3()
  const c = new Vector3()
  const n = new Vector3()
  const uDir = new Vector3()
  const vDir = new Vector3()
  const down: number[] = []
  const side: number[] = []
  const tris = pos.count / 3
  for (let t = 0; t < tris; t++) {
    const o = t * 3
    a.fromBufferAttribute(pos, o)
    b.fromBufferAttribute(pos, o + 1)
    c.fromBufferAttribute(pos, o + 2)
    n.subVectors(b, a)
      .cross(new Vector3().subVectors(c, a))
      .normalize()
    // 面内正交基：u 尽量沿梁长，v = n × u（面内、垂直 u）。
    // 端面（法线≈±梁轴）时 u 退化成 0，改用「轴向 × 法线」取横向。
    if (Math.abs(n.dot(A)) > 0.85) uDir.crossVectors(A, n).normalize()
    else uDir.copy(A)
    vDir.crossVectors(n, uDir).normalize()
    for (let k = 0; k < 3; k++) {
      const p = k === 0 ? a : k === 1 ? b : c
      uv[(o + k) * 2] = p.dot(uDir) * dens
      uv[(o + k) * 2 + 1] = p.dot(vDir) * dens
    }
    // 源码判据：normal·(0,0,-1) > 0.5 即朝下的面 → slot1「龙肚子」
    ;(n.y < -0.6 ? down : side).push(o, o + 1, o + 2)
  }
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  g.setIndex([...down, ...side])
  g.clearGroups()
  g.addGroup(0, down.length, 1) // 1 = 转角龙（底面）
  g.addGroup(down.length, side.length, 0) // 0 = 深绿漆
  return g
}

/** 单根椽件实体：有 assetKey 走 Blender 资产（X 轴对齐段方向），否则程序化圆柱/方柱 */
const RafterSolidMesh = memo(function RafterSolidMesh({ s }: { s: RafterSolid }) {
  const tpl = useSolidAsset(s.assetKey ?? 'rafter')
  // 翼角飞椽：pts 是 5 点闭合截面轮廓（已变换到 three 世界坐标且共面），沿该截面法线
  // 居中挤出成一根完整扭向椽。源码 __drawCornerFlyrafter 正是把截面沿局部 Y 挤出。
  // 注意：不能假设截面在 X-Z 平面用 (p[0],p[2]) 建 Shape —— 经 rz/ry 旋转后截面是倾斜的，
  // 那样会退化成零面积薄片（椽子看起来"没了"）。这里用三点求平面法线，在平面自身坐标系里投影。
  const extrudeGeo = useMemo(() => {
    if (!s.extrudeY || s.pts.length < 3) return null
    const t = s.extrudeY
    const P = s.pts.map((p) => new Vector3(p[0], p[1], p[2]))
    const p0 = P[0]
    // 找不共线的三点求法线 n，取首段为平面内 u，v = n × u
    let n = new Vector3()
    for (let i = 1; i + 1 < P.length && n.lengthSq() < 1e-12; i++) {
      n = new Vector3().subVectors(P[i], p0).cross(new Vector3().subVectors(P[i + 1], p0))
    }
    if (n.lengthSq() < 1e-12) return null
    n.normalize()
    const u = new Vector3().subVectors(P[1], p0).normalize()
    const v = new Vector3().crossVectors(n, u).normalize()
    const shape = new Shape()
    P.forEach((p, i) => {
      const d = new Vector3().subVectors(p, p0)
      const a = d.dot(u), b = d.dot(v)
      if (i === 0) shape.moveTo(a, b)
      else shape.lineTo(a, b)
    })
    shape.closePath()
    const g = new ExtrudeGeometry(shape, { depth: t, bevelEnabled: false, curveSegments: 1 })
    // 局部 (a,b,depth) → 世界 p0 + u*a + v*b + n*(depth - t/2)，挤出居中
    const o = new Vector3().copy(p0).addScaledVector(n, -t / 2)
    g.applyMatrix4(new Matrix4().set(
      u.x, v.x, n.x, o.x,
      u.y, v.y, n.y, o.y,
      u.z, v.z, n.z, o.z,
      0, 0, 0, 1,
    ))
    g.computeVertexNormals()
    // 仔角梁：借资产的材质与 UV 口径（docs/47），其余挤出件（翼角飞椽）仍纯色
    return s.assetKey === 'jiaoliang_child' ? dressJiaoliangGeometry(g, P, s.extrudeY) : g
  }, [s.extrudeY, s.pts, s.assetKey])
  useEffect(() => () => extrudeGeo?.dispose(), [extrudeGeo])

  // 仔角梁的双材质：GLB 的两个槽 [Paint.Green.Dark, Paint.samll-corner-rafter]
  const jlMats = useMemo(() => {
    const arr: Material[] = []
    tpl?.traverse((o) => {
      const m = o as unknown as { isMesh?: boolean; material?: Material | Material[] }
      if (!m.isMesh || !m.material) return
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) {
        if (!arr.includes(x)) arr.push(x)
      }
    })
    if (arr.length < 2) return null
    // 名字匹配优先（GLB 顺序改了就靠这个兜底），失败按槽序
    const green = arr.find((m) => /Green\.Dark/i.test(m.name)) ?? arr[0]
    const dragon = arr.find((m) => /samll|corner.?rafter|dragon/i.test(m.name)) ?? arr[1]
    return [green, dragon]
  }, [tpl])

  if (extrudeGeo) {
    if (s.assetKey === 'jiaoliang_child' && jlMats) {
      return <mesh name="jl.extrude" geometry={extrudeGeo} castShadow receiveShadow material={jlMats} />
    }
    return (
      <mesh name="jl.plain" geometry={extrudeGeo} castShadow receiveShadow>
        <meshStandardMaterial color={s.color} roughness={0.78} side={DoubleSide} />
      </mesh>
    )
  }

  const parts: React.ReactNode[] = []
  const segs = solidAssetParts(s)
  for (let i = 0; i < segs.length; i++) {
    const { mid, dir, len } = segs[i]
    if (s.assetKey && tpl) {
      // 资产长轴 glTF X → 对齐到段方向 dir；断面按 golden dim 缩放。
      // 飞椽资产的回纹彩画只做在 X=-1 端（椽头），而 dir 指向檐外椽头，
      // 若直接 +X→dir 会把彩画端翻进屋内，故对飞椽取反对齐轴。
      const o = placeSolidSegment(tpl, s.assetKey, mid, dir, len, s.shape.section, s.assetKey === 'flyrafter')
      parts.push(<primitive key={i} object={o} />)
      continue
    }
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().normalize())
    if (s.shape.round) {
      parts.push(
        <mesh key={i} position={mid} quaternion={q} castShadow>
          <cylinderGeometry args={[s.shape.radius, s.shape.radius, len, 7, 1]} />
          <meshStandardMaterial color={s.color} roughness={0.8} />
        </mesh>,
      )
    } else {
      const [d1, d2] = s.shape.section
      parts.push(
        <mesh key={i} position={mid} quaternion={boxQuaternionUpright(dir)} castShadow>
          <boxGeometry args={[d1, len, d2]} />
          <meshStandardMaterial color={s.color} roughness={0.82} />
        </mesh>,
      )
    }
  }
  return <group>{parts}</group>
})

/**
 * 翼角小连檐 —— 源码 `buildRoof.__buildCornerRafterEave`。
 *
 * 它**不是资产件**：一件 1.5DK × 1.8DK 的矩形截面（与里口木同断面）沿翼角参考线
 * 扫掠，贴在翼角椽头下皮，把四角的椽头连起来。golden 里也不作为实体返回
 * （`getCornerRafterData` 只给那条 `corner_rafter_curve`），所以几何必须现算 ——
 * 扫掠口径（截面朝向 / tilt 参与 / 四角怎么镜像）见 `corner-eave.ts` 的注释，
 * 那边有对着 Blender 真网格的误差数据（≤0.3 mm）。
 */
const CornerEave = memo(function CornerEave({ it, dk }: { it: RafterItem; dk: number }) {
  const geo = useMemo(() => buildCornerEaveGeometry(it, dk), [it, dk])
  // 几何随 dk / 曲线变，旧的要释放；材质由 R3F 管，不在这里 dispose
  useEffect(() => () => geo?.dispose(), [geo])
  if (!geo) return null
  return (
    <mesh name="corner.eave" geometry={geo} castShadow receiveShadow>
      <meshStandardMaterial
        color={RAFTER_STYLE.lkm.color}
        roughness={0.85}
        side={DoubleSide}
      />
    </mesh>
  )
})

/**
 * 一根椽件的折线 → 若干「资产段」（位置 / 方向 / 长度）。
 *
 * 合批与单件渲染共用这一份拆分，避免两条路径各写一遍而慢慢走样。
 */
function solidAssetParts(s: RafterSolid): { mid: Vector3; dir: Vector3; len: number }[] {
  const out: { mid: Vector3; dir: Vector3; len: number }[] = []
  for (let i = 0; i < s.pts.length - 1; i++) {
    const a = new Vector3(...s.pts[i])
    const b = new Vector3(...s.pts[i + 1])
    const dir = b.clone().sub(a)
    const len = dir.length()
    if (len < 1e-6) continue
    out.push({ mid: a.clone().add(b).multiplyScalar(0.5), dir, len })
  }
  return out
}

/**
 * 一段椽 → 资产实例的变换矩阵（纯函数，不碰 Object3D）。
 *
 * 单件渲染走 `placeSolidSegment`（clone + 摆位），合批走 InstancedMesh 直接写
 * 这套矩阵 —— 两条路径必须逐位一致，所以数学只保留在这里一份。
 *
 * 显式正交基：长轴 X=axis，断面“高”轴(glTF Y)尽量朝世界竖直，
 * 避免 setFromUnitVectors 在斜向(有坡度)椽上产生任意 roll，使方椽断面变成菱形(用户反馈)。
 * `reverseAxis`：把 glTF −X 端（飞椽彩画椽头）对齐到 dir 指向的檐外端。
 */
function solidSegmentMatrix(
  assetKey: string,
  mid: Vector3,
  dir: Vector3,
  len: number,
  section: [number, number],
  reverseAxis = false,
  out = new Matrix4(),
): Matrix4 {
  const base = SOLID_ASSET_DIM[assetKey] ?? SOLID_ASSET_DIM.rafter
  // 资产断面 Y/Z 对应 section[0]/[1]；长轴 X 缩放到 len
  const scale = new Vector3(len / base[0], section[0] / base[1], section[1] / base[2])
  const axis = reverseAxis ? dir.clone().negate() : dir.clone()
  const t = axis.clone().normalize()
  const up = new Vector3(0, 1, 0)
  let ey = up.clone().addScaledVector(t, -up.dot(t))
  if (ey.lengthSq() < 1e-8) ey = new Vector3(0, 0, 1).addScaledVector(t, -t.z)
  ey.normalize()
  const ez = new Vector3().crossVectors(t, ey).normalize()
  // glTF X→t, Y→ey(竖直), Z→ez
  const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(t, ey, ez))
  return out.compose(mid, q, scale)
}

/** 把单元件资产实例摆到一段折线上（X 轴对齐 dir，断面按 dim 缩放）；放在组件外避免 hooks 在循环里 */
function placeSolidSegment(
  tpl: Object3D,
  assetKey: string,
  mid: Vector3,
  dir: Vector3,
  len: number,
  section: [number, number],
  reverseAxis = false,
): Object3D {
  const o = tpl.clone(true)
  solidSegmentMatrix(assetKey, mid, dir, len, section, reverseAxis).decompose(
    o.position,
    o.quaternion,
    o.scale,
  )
  return o
}

/**
 * 椽件合批：把几百根「同资产同材质」的椽合成 InstancedMesh（性能，docs/58）。
 *
 * 为什么要合：椽子的几何与材质本来就**完全共享**（rafter.glb 只有 3 个 primitive、
 * flyrafter.glb 只有 2 个），却因为「每根 clone 一份 Object3D」而每根发一次绘制调用。
 * 3 间悬山实测：合批前 2478 个 mesh / 2474 次绘制调用，其中椽子 1716 次（69%），
 * 而整场三角形有 54.6 万 —— 瓶颈是驱动层逐物体开销 + 阴影 pass 再来一遍，不是算力。
 * 合批后 767 个 mesh / 763 次绘制调用，椽子部分只剩 5 次。
 *
 * 合批粒度 = (资产, primitive)：rafter 的 3 个 primitive 各出 1 个 InstancedMesh，
 * 实例数 = 椽根数（468），于是 1404 次调用变成 **3 次**；飞椽同理 312 → 2 次。
 *
 * 单实例矩阵由 `solidSegmentMatrix` 给出，与单件路径逐位相同（同一份数学），
 * 所以合批不会改变任何一根椽的朝向/断面 —— 非等比缩放在 three 的 instancing
 * 法线变换里是精确的（等价于 inverse-transpose），不会把方椽照成菱形。
 *
 * `castShadow` 保持 true：合批后椽子的阴影只多 5 次绘制调用（实测关掉后总调用数
 * 仍是 763，无变化），而檐下的接触阴影是有用的，所以不做「椽子不投影」。
 */
const RAFTER_BATCH_KEYS = new Set(['rafter', 'flyrafter'])

/**
 * 圆椽合批：assetKey 为空、截面为圆的椽（仔角梁旁的圆椽段）原来每根一个
 * `<mesh><cylinderGeometry/><meshStandardMaterial/></mesh>`，一栋动辄两百根。
 * 这里按颜色把它们合成单位圆柱实例批：半径/长度都烘进实例矩阵，7 边截面不变。
 */
const ROUND_RAFTER_GEO = new CylinderGeometry(1, 1, 1, 7, 1)

const RoundRafterBatch = memo(function RoundRafterBatch({ solids }: { solids: RafterSolid[] }) {
  const groups = useMemo(() => {
    const map = new Map<string, { color: string; material: Material; matrices: Matrix4[] }>()
    for (const s of solids) {
      if (s.extrudeY || s.assetKey || !s.shape.round) continue
      const k = s.color
      let g = map.get(k)
      if (!g) {
        g = {
          color: k,
          material: new MeshStandardMaterial({ color: k, roughness: 0.8 }),
          matrices: [],
        }
        map.set(k, g)
      }
      for (const p of solidAssetParts(s)) {
        const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), p.dir.clone().normalize())
        g.matrices.push(
          new Matrix4().compose(
            p.mid,
            q,
            new Vector3(s.shape.radius, p.len, s.shape.radius),
          ),
        )
      }
    }
    return [...map.values()]
  }, [solids])
  if (!groups.length) return null
  return (
    <>
      {groups.map((g) => (
        <TileBatch
          key={g.color}
          name={`rafter.round.${g.color}`}
          geometry={ROUND_RAFTER_GEO}
          material={g.material}
          matrices={g.matrices}
        />
      ))}
    </>
  )
})

const RafterBatch = memo(function RafterBatch({
  solids,
  castShadow = true,
}: {
  solids: RafterSolid[]
  castShadow?: boolean
}) {
  // 两个模板都把几何/材质以引用形式带过来（useGLTF 缓存共享），这里只取用不改
  const rafter = useSolidAsset('rafter')
  const fly = useSolidAsset('flyrafter')

  const meshes = useMemo(() => {
    // 按资产收集实例矩阵
    const groups = new Map<string, Matrix4[]>()
    for (const s of solids) {
      const key = s.assetKey
      if (!key || !RAFTER_BATCH_KEYS.has(key)) continue
      let list = groups.get(key)
      if (!list) groups.set(key, (list = []))
      for (const p of solidAssetParts(s)) {
        list.push(
          solidSegmentMatrix(key, p.mid, p.dir, p.len, s.shape.section, key === 'flyrafter'),
        )
      }
    }
    const src: Record<string, Object3D | null> = { rafter, flyrafter: fly }
    const out: InstancedMesh[] = []
    for (const [key, mats] of groups) {
      const tpl = src[key]
      if (!tpl || !mats.length) continue
      tpl.traverse((o) => {
        const m = o as Mesh
        if (!m.isMesh || !m.geometry || !m.material) return
        const inst = new InstancedMesh(m.geometry, m.material as Material, mats.length)
        for (let i = 0; i < mats.length; i++) inst.setMatrixAt(i, mats[i])
        inst.instanceMatrix.needsUpdate = true
        inst.castShadow = castShadow
        inst.receiveShadow = true
        // 整批覆盖整栋，逐批视锥剔除反而多一次计算
        inst.frustumCulled = false
        inst.name = `rb.${key}.${m.name || out.length}`
        inst.computeBoundingSphere()
        out.push(inst)
      })
    }
    return out
  }, [solids, rafter, fly, castShadow])

  useEffect(
    () => () => {
      // 只释放实例缓冲；几何/材质归 useGLTF 缓存，不能在这里 dispose
      for (const m of meshes) m.dispose()
    },
    [meshes],
  )

  return (
    <group name="rafter.batch">
      {meshes.map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
    </group>
  )
})

const RafterSkeleton = memo(
  function RafterSkeleton({ b }: { b: BData }) {
    // 分三段缓存：改柱高/台明等无关字段时，檩位与椽件数据全部复用，不重算
    const pts = useFieldMemo(b, getPurlinPos, SPEC_DEPS.getPurlinPos)
    const base = useFieldMemo(b, (bb) => getRafterData(bb, pts), SPEC_DEPS.getRafterData, [pts])
    // 翼角椽在 pyd 里由 `dataRafterCorner.getCornerRafterData` 单独返回，不在 getRafterData 里
    const items = useFieldMemo(
      b,
      (bb) => {
        // 歇山的山花补齐檐椽(rafter_tympanum) 是 FB 檐椽的复制品：数据层 location/dimensions
        // 与正身檐椽逐位相同，源码(buildRoof.py:270-306)靠 bisect 裁剪 + 独立"山花层"错开，
        // 使其只补山花板外那一小段。渲染层不消费 bisect/分层，两份相同椽全长重叠 → z-fighting
        // 闪烁（用户："只有歇山闪、像两根椽重合"）。FB 檐椽已铺满全长，跳过这份冗余补齐椽。
        const main = base.filter((x) => x.type !== 'rafter_tympanum')
        return [...main, ...getCornerRafterData(bb, pts, base)]
      },
      SPEC_DEPS.getCornerRafterData,
      [pts, base],
    )
    const built = useMemo(() => {
      const solids: RafterSolid[] = []
      const guides: RafterGuide[] = []
      /** 翼角小连檐：数据层没有独立实体件，是「里口木截面 × 翼角参考线」扫掠出来的 */
      const eaves: RafterItem[] = []

      for (const it of items) {
        const st = RAFTER_STYLE[it.type] ?? { color: '#8a8171', w: 1.2 }
        const shape = rafterSectionOf(it, b.DK)

        /**
         * 两条翼角定位线先拦下：它们的 `curve_points` 是绝对坐标，
         * 而后面的罗锅椽分支按「x 恒 0、y/z 绝对」解释，走错分支会把四角画错位。
         * 这类对象不是实体构件（pyd 侧无 loc/rot/dim），仅作翼角曲线的示意。
         */
        if (it.type.endsWith('_curve') && it.type.startsWith('corner_') && it.curve_points?.length) {
          const cmx = it.mirror_axis?.[0] ?? false
          const cmy = it.mirror_axis?.[1] ?? false
          const dg = diagSpec(it)
          const forms: Triple3[][] = [it.curve_points as Triple3[]]
          if (dg) forms.push((it.curve_points as Triple3[]).map((p) => diagMirrorPoint(p, dg.c, dg.phi)))
          for (const form of forms) {
            for (const sx of cmx ? [1, -1] : [1]) {
              for (const sy of cmy ? [1, -1] : [1]) {
                guides.push({
                  pts: form.map((p) => up(p[0] * sx, p[1] * sy, p[2])),
                  color: st.color,
                  w: st.w,
                })
              }
            }
          }
          // 同一条曲线也是小连檐的扫掠轴（源码二者共用 `crCurve`）
          eaves.push(it)
          continue
        }

        /**
         * 翼角飞椽本体：vectors 是相对 cfr.location 的局部坐标 —— 但它是**闭合截面轮廓**
         * （源码 __drawCornerFlyrafter：v0椽腰下皮→v1椽头下皮→v2椽头上皮→v3椽腰上皮→v4椽尾，
         *  飞头四边面 + 飞尾三角面），沿局部 Y 挤出 FLYRAFTER_H(=1.5DK) 成一整根扭向椽。
         * 曾误当折线拆成 4 段各摆一根 flyrafter 资产，翼角处出现多截错位短块（用户反馈）。
         * 此处改按截面挤出单根实体。用 rotation=[0,ry,rz] 变换到世界后再做镜像。
         */
        if (it.type === 'corner_flyrafter' && it.vectors?.length) {
          const world = vectorsToWorld(it)
          const dg = diagSpec(it)
          // 闭合轮廓 5 点里：v4=椽尾，(v1+v2)/2=椽头中点。只取这根主轴摆**一根** flyrafter
          // 资产，保留椽头回纹彩画。两个历史错误：①把 5 点当折线拆 4 段→错位短块；
          // ②改挤出几何→几何忠实但丢了资产彩画（用户："翼角飞椽没有彩画"）。
          const tail = world[4]
          const head: Triple3 = [
            (world[1][0] + world[2][0]) / 2,
            (world[1][1] + world[2][1]) / 2,
            (world[1][2] + world[2][2]) / 2,
          ]
          const spine: Triple3[] = [tail, head]
          const forms: Triple3[][] = [spine]
          if (dg) forms.push(spine.map((p) => diagMirrorPoint(p, dg.c, dg.phi)))
          for (const form of forms) {
            for (const sx of it.mirror_axis?.[0] ? [1, -1] : [1]) {
              for (const sy2 of it.mirror_axis?.[1] ? [1, -1] : [1]) {
                solids.push({
                  pts: form.map((p) => up(p[0] * sx, p[1] * sy2, p[2])),
                  color: st.color,
                  shape,
                  assetKey: 'flyrafter',
                })
              }
            }
          }
          continue
        }

        /**
         * 仔角梁（jiaoliang_child）：6 个 vectors 是一个**闭合六边形截面**
         * （源码 __drawSmallCornerBeam buildRoof.py:1263-1350：尾面 v0-v1-v2-v3 +
         *  头面 v0-v3-v4-v5 共享腰边；外轮廓按 v0→v1→v2→v3→v4→v5 闭合），
         *  沿 Y 挤出 JIAOLIANG_Y=3DK 厚度成**一根**变截面梁。
         * 局部 vectors 全在 Y=0 平面，经 rotation=[0,ry,rz] 后仍在 Xc-Zc 平面内，
         * 故与翼角飞椽共用 extrudeY 挤出单根实体。
         * 曾误取 [w1,w0,w3,w4] 当折线 → 渲染成 3 段方柱（用户反馈"为什么是三段"）。
         */
        if (it.type === 'jiaoliang_child' && it.vectors?.length === 6) {
          const w = vectorsToWorld(it)
          const outline: Triple3[] = w
          for (const sx of it.mirror_axis?.[0] ? [1, -1] : [1]) {
            for (const sy of it.mirror_axis?.[1] ? [1, -1] : [1]) {
              solids.push({
                pts: outline.map((p) => up(p[0] * sx, p[1] * sy, p[2])),
                color: st.color,
                shape,
                extrudeY: 3 * b.DK,
                assetKey: 'jiaoliang_child',
              })
            }
          }
          continue
        }

        const [, ry, rz] = it.rotation
        const L = it.dimensions[0]
        const c = it.location
        const mx = it.mirror_axis?.[0] ?? false
        const my = it.mirror_axis?.[1] ?? false

        // 局部基：x̂ 沿件长（rotation 作用后），ŷ 沿阵列
        const ax: Triple3 = [
          Math.cos(ry) * Math.cos(rz),
          Math.cos(ry) * Math.sin(rz),
          -Math.sin(ry),
        ]
        const ay: Triple3 = [-Math.sin(rz), Math.cos(rz), 0]

        /**
         * 阵列方向取决于 offset 落在哪个局部轴上：
         *   · 前后檐件 rotation=[0,θ,π/2], offset=[0,−spacing,0] → 沿局部 Y = 世界 −X
         *   · 两山件   rotation=[0,θ,0],   offset=[0,+spacing,0] → 沿局部 Y = 世界 +Y
         *   · 罗锅椽   offset=[+spacing,0,0]                    → 沿局部 X = 世界 +X
         */
        const off = it.array?.offset ?? [0, 0, 0]
        const useY = Math.abs(off[1]) >= Math.abs(off[0])
        const axis: Triple3 = useY ? ay : ax
        const stepLen = useY ? off[1] : off[0]

        const n = it.array?.count ?? 1
        // 实体化满铺：不再抽样，每根椽都出实体（抽样只用于骨线示意）
        for (let k = 0; k < n; k++) {
          const shift: Triple3 = [k * stepLen * axis[0], k * stepLen * axis[1], k * stepLen * axis[2]]
          for (const sx of mx ? [1, -1] : [1]) {
            for (const sy of my ? [1, -1] : [1]) {
              if (it.curve_points?.length) {
                // 罗锅椽：折线。curve_points 的 x 恒 0，y/z 已是绝对坐标
                const wx = (c[0] + shift[0]) * sx
                solids.push({
                  pts: it.curve_points.map((p) => up(wx, p[1] * sy, p[2] + shift[2])),
                  color: st.color,
                  shape,
                })
              } else {
                // 飞椽的 vectors 从 location(椽根) 起算到 location+L(椽头)，椽头要挑出檐椽头；
                // 其余椽件 location 是中心点，按 ±L/2 铺。若飞椽也居中，椽头会缩进檐内显得短。
                const isFly = it.type === 'rafter_fly'
                const t0 = isFly ? 0 : -L / 2
                const t1 = isFly ? L : L / 2
                const raw0: Triple3 = [c[0] + shift[0] + t0 * ax[0], c[1] + shift[1] + t0 * ax[1], c[2] + shift[2] + t0 * ax[2]]
                const raw1: Triple3 = [c[0] + shift[0] + t1 * ax[0], c[1] + shift[1] + t1 * ax[1], c[2] + shift[2] + t1 * ax[2]]
                const forms: Triple3[][] = [[raw0, raw1]]
                if (it.type === 'corner_rafter') {
                  const dg = diagSpec(it)
                  if (dg) {
                    forms.push([
                      diagMirrorPoint(raw0, dg.c, dg.phi),
                      diagMirrorPoint(raw1, dg.c, dg.phi),
                    ])
                  }
                }
                // 圆椽 / 飞椽 / 老角梁走 Blender 资产；方木（大连檐/里口木/由戗）保持程序化。
                // 仔角梁(jiaoliang_child)走 extrudeY 分支（在循环外特判），几何数据驱动、
                // 只借 cornerbeam_s 的材质（docs/47）。
                let assetKey: string | undefined
                if (it.type === 'rafter_fly') assetKey = 'flyrafter'
                else if (it.type === 'rafter_yan' || it.type === 'rafter_hua' || it.type === 'rafter_ji' || it.type === 'corner_rafter') assetKey = 'rafter'
                else if (it.type === 'jiaoliang') assetKey = 'cornerbeam'
                for (const form of forms) {
                  // 源码顺序：先 bisect 再 mirror。对未镜像的 [world0,world1] 裁平面，
                  // 再交给下面的 up(...) 做 X/Y 镜像 —— 四角的裁口自然对称。
                  // 花架椽/脑椽越出由戗的那截就是在这里被切掉的。
                  const clipped = it.bisect
                    ? clipSegmentByBisect(form[0], form[1], it.bisect)
                    : form
                  if (!clipped) continue
                  solids.push({
                    pts: [
                      up(clipped[0][0] * sx, clipped[0][1] * sy, clipped[0][2]),
                      up(clipped[1][0] * sx, clipped[1][1] * sy, clipped[1][2]),
                    ],
                    color: st.color,
                    shape,
                    assetKey,
                  })
                }
              }
            }
          }
        }
      }

      /**
       * 翼角大连檐（docs/44）—— pyd **不生成**这件（golden `getCornerRafterData`
       * 只有 corner_rafter / corner_flyrafter / 两条定位线），正身大连檐止于里口木半长
       * `x = Lx`，转角处断开。本段是超出源码的**增补**，只在渲染层合成，不进数据层，
       * 因此不参与任何 golden 差分。
       *
       * 几何口径全部复用已闭合的上游量，不引入新参数：
       *   · 中心线 = 翼角飞椽定位线（下皮线）上的点 + 正身端头的「下皮→中心」偏移；
       *     定位线第 0 点 `f0` 正是正身大连檐端面所在的 x，故起点天然接严。
       *   · 中间点为每根翼角飞椽的 `cfrHead`（飞椽头与定位线交点，41/41 已闭合）；
       *     末点取定位线端点 `f3`（角梁翘头处），连檐随翘收头。
       *   · 截面同正身 dly：dimensions[1]×[2] = 1.5DK 宽 × 3DK 高，竖直立放。
       *   · 折角处按半宽 tan(θ/2) 做斜接（miter）补齐，不用固定搭接量。
       */
      const dlyFb = items.find((x) => x.aca_type === 'rafter_dly_fb')
      const flyCurveIt = items.find((x) => x.aca_type === 'corner_flyrafter_curve')
      const cfrs = items.filter((x) => x.aca_type === 'corner_flyrafter')
      if (dlyFb && flyCurveIt?.curve_points?.length && cfrs.length) {
        const cp = flyCurveIt.curve_points as Triple3[]
        const f0 = cp[0]
        const f3 = cp[cp.length - 1]
        const offY = dlyFb.location[1] - f0[1]
        const offZ = dlyFb.location[2] - f0[2]
        // 中心线点（spec 坐标，正象限）：起点 = 正身连檐端头中心
        const start: Triple3 = [f0[0], dlyFb.location[1], dlyFb.location[2]]
        const heads = cfrs.map((c) => {
          const h = (c.cfrHead as Triple3) ?? [0, 0, 0]
          return [h[0], h[1] + offY, h[2] + offZ] as Triple3
        })
        const end: Triple3 = [f3[0], f3[1] + offY, f3[2] + offZ]
        const dg = diagSpec(flyCurveIt)
        const runs: Triple3[][] = [[start, ...heads, end]]
        if (dg) {
          // 对角弧只镜像中间点：起点落在山面正身连檐端头（镜像后与它逐位重合），
          // 终点则共用 `f3`（翼角定位线端点 = 角梁翘头），否则镜像会把角端错开
          // 约 0.1m，两弧在角梁两侧收不了同一个头。
          runs.push([start, ...heads, end].map((p, i, a) =>
            i === a.length - 1 ? end : diagMirrorPoint(p, dg.c, dg.phi),
          ))
        }

        const sec: [number, number] = [
          dlyFb.dimensions[1] || 1.5 * b.DK,
          dlyFb.dimensions[2] || 3 * b.DK,
        ]
        const EXT = 0.03
        for (const run of runs) {
          // 每段方向单位向量 + 端点外伸量（斜接：外侧在角平分面处补齐，
          // 不用固定搭接量——固定值会让折角外侧冒出尖刺、内侧重叠过厚）
          const dirs: Triple3[] = []
          for (let i = 0; i < run.length - 1; i++) {
            const d: Triple3 = [
              run[i + 1][0] - run[i][0],
              run[i + 1][1] - run[i][1],
              run[i + 1][2] - run[i][2],
            ]
            const l = Math.hypot(d[0], d[1], d[2])
            dirs.push(l > 1e-9 ? [d[0] / l, d[1] / l, d[2] / l] : [1, 0, 0])
          }
          /** 相邻两段夹角的一半 → 斜接外伸 = 半宽·tan(θ/2)，夹在 [0, 5cm] */
          const miter = (i: number, j: number): number => {
            if (i < 0 || j >= dirs.length) return 0
            const dot = Math.max(-1, Math.min(1, dirs[i][0] * dirs[j][0] + dirs[i][1] * dirs[j][1] + dirs[i][2] * dirs[j][2]))
            return Math.min(0.05, (sec[0] / 2) * Math.tan(Math.acos(dot) / 2))
          }
          for (const sx of [1, -1]) {
            for (const sy of [1, -1]) {
              for (let i = 0; i < run.length - 1; i++) {
                const a = run[i]
                const c = run[i + 1]
                const u = dirs[i]
                const len = Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2])
                if (len < 1e-6) continue
                // 首段起点伸入正身连檐、末段终点包过角梁头，各留 3cm
                const e0 = i === 0 ? EXT : miter(i - 1, i)
                const e1 = i === run.length - 2 ? EXT : miter(i, i + 1)
                solids.push({
                  pts: [
                    up((a[0] - u[0] * e0) * sx, (a[1] - u[1] * e0) * sy, a[2] - u[2] * e0),
                    up((c[0] + u[0] * e1) * sx, (c[1] + u[1] * e1) * sy, c[2] + u[2] * e1),
                  ],
                  color: RAFTER_STYLE.dly.color,
                  shape: { round: false, radius: 0, section: sec },
                })
              }
            }
          }
        }
      }
      return { solids, guides, eaves }
    }, [items])

    /**
     * 分流：能合批的（rafter / flyrafter，共用 3 份 / 2 份几何）走 InstancedMesh，
     * 其余（仔角梁挤出体、翼角飞椽挤出体、程序化方木/圆柱、老角梁）保持单件。
     * 判据必须与 `RafterBatch` 内部一致，否则会出现零件被两边都画或都不画。
     */
    const batching = useMemo(() => {
      const batch: RafterSolid[] = []
      const round: RafterSolid[] = []
      const single: RafterSolid[] = []
      for (const s of built.solids) {
        if (!s.extrudeY && s.assetKey && RAFTER_BATCH_KEYS.has(s.assetKey)) batch.push(s)
        else if (!s.extrudeY && !s.assetKey && s.shape.round) round.push(s)
        else single.push(s)
      }
      return { batch, round, single }
    }, [built])

    return (
      <group>
        <RafterBatch solids={batching.batch} />
        <RoundRafterBatch solids={batching.round} />
        {batching.single.map((s, i) => (
          <RafterSolidMesh key={i} s={s} />
        ))}
        {built.eaves.map((it, i) => (
          <CornerEave key={`e${i}`} it={it} dk={b.DK} />
        ))}
        {built.guides.map((g, i) => (
          <Line key={`g${i}`} points={g.pts} color={g.color} lineWidth={g.w} />
        ))}
      </group>
    )
  },
  (prev, next) => bEqual(prev.b, next.b, RAFT_DEPS),
)

const WB_DEPS = mergeDeps(
  SPEC_DEPS.getPurlinPos,
  SPEC_DEPS.getRafterData,
  SPEC_DEPS.getCornerRafterData,
  SPEC_DEPS.getWangbanData,
)

/**
 * 山花彩画三张图 —— 从用户导出的 `D:/桌面/山花板.glb` 内嵌 `bufferView` 原样提出
 * （材质 `Paint.GableBoard`：`shanhua_Diffuse.jpg` / `shanhua_Normal.png` /
 * `shanhua_Metalness…Roughness`，各 1024²）。
 * Diffuse 走 sRGB；法线、粗糙度保持线性（`SRGBColorSpace` 只给 map）。
 * UV 由几何层 `wbAddShanhuaUV` 按板面 (进深, 高) 满铺 0..1，与源码
 * `UvUnwrap(CUBE, scaleToBounds=True)` 同口径。
 */
const SHANHUA_TEX_URLS = [
  '/textures/shanhua/shanhua_diffuse.jpg',
  '/textures/shanhua/shanhua_normal.png',
  '/textures/shanhua/shanhua_rough.png',
]

/** glb 里 normalTexture.scale = 8（Blender 强度 8）；three 直接当 xy 乘数会过强 */
const SHANHUA_NORMAL_SCALE = new Vector2(1.4, 1.4)

function useShanhuaTextures() {
  const list = useTexture(SHANHUA_TEX_URLS) as Texture[]
  return useMemo(() => {
    const [map, normalMap, roughnessMap] = list
    map.colorSpace = SRGBColorSpace
    for (const t of list) {
      t.anisotropy = TEX_ANISOTROPY
      t.needsUpdate = true
    }
    return { map, normalMap, roughnessMap }
  }, [list])
}

const WangbanLayer = memo(
  function WangbanLayer({ b }: { b: BData }) {
    const shanhuaTex = useShanhuaTextures()
    const pts = useFieldMemo(b, getPurlinPos, SPEC_DEPS.getPurlinPos)
    const raft = useFieldMemo(b, (bb) => getRafterData(bb, pts), SPEC_DEPS.getRafterData, [pts])
    const items = useFieldMemo(
      b,
      (bb) => {
        // 有斗栱时挑檐桁不进椽望（`dataRafter.getRafterPos` 内部剔除，实测 30/30）
        const dg = resolveDougong(bb)
        const rp = dg.extend > 1e-9 ? pts.slice(1) : pts
        // 博脊顶用**全量**檩位算（有斗栱时 rp 少了挑檐桁那一点，自己算会高 0.16 m）
        return getWangbanData(
          bb,
          rp,
          raft,
          getCornerRafterData(bb, pts, raft),
          bojiTopZ(bb, rp, getTileDim(bb)),
        )
      },
      SPEC_DEPS.getWangbanData,
      [pts, raft],
    )
    const geos = useMemo(() => wbGeometries(items, b.DK), [items, b.DK])
    if (!geos.length) return null
    return (
      <group>
        {geos.map(([type, g]) => (
          <mesh key={type} name={`wangban.${type}`} geometry={g} castShadow receiveShadow>
            {type === SHANHUA_PAINT_TYPE ? (
              <meshStandardMaterial
                map={shanhuaTex.map}
                normalMap={shanhuaTex.normalMap}
                normalScale={SHANHUA_NORMAL_SCALE}
                roughnessMap={shanhuaTex.roughnessMap}
                roughness={0.92}
                metalness={0}
                side={DoubleSide}
              />
            ) : (
              <meshStandardMaterial
                color={WB_COLOR[type] ?? '#c0ae8b'}
                roughness={type === 'bofeng_nail' ? 0.5 : 0.82}
                metalness={type === 'bofeng_nail' ? 0.2 : 0}
                side={DoubleSide}
              />
            )}
          </mesh>
        ))}
      </group>
    )
  },
  (a, b) => bEqual(a.b, b.b, WB_DEPS),
)

const TILE_DEPS = mergeDeps(
  SPEC_DEPS.getPurlinPos,
  SPEC_DEPS.getRafterData,
  SPEC_DEPS.getGridData,
  SPEC_DEPS.getRidgeData,
)

/** 一片跨在戗脊线上的瓦：世界矩阵 + 该处的竖直切割平面 */
interface CutTile {
  kind: TileKind
  matrix: Matrix4
  plane: CutPlane
  /** 保留 `no·(p−co) ≤ 0` 一侧（前坡）还是 `≥ 0`（两山） */
  keepInside: boolean
}

/** 一类瓦的实例批（`InstancedMesh`：同几何 + 每实例一个矩阵） */
function TileBatch({
  name,
  geometry,
  material,
  matrices,
}: {
  name?: string
  geometry: BufferGeometry
  material: Material
  matrices: Matrix4[]
}) {
  const ref = useRef<InstancedMesh>(null)
  useLayoutEffect(() => {
    const m = ref.current
    if (!m) return
    for (let i = 0; i < matrices.length; i++) m.setMatrixAt(i, matrices[i])
    m.instanceMatrix.needsUpdate = true
    m.computeBoundingSphere()
  }, [matrices])
  if (!matrices.length) return null
  return (
    <instancedMesh
      ref={ref}
      name={name ?? 'tile.batch'}
      args={[geometry, material, matrices.length]}
      castShadow
      receiveShadow
      // 实例跨度覆盖整片屋面，包围球由矩阵算（负行列式的镜像也要算进去）
      frustumCulled={false}
    />
  )
}

/**
 * 瓦作层：瓦面（板瓦 / 筒瓦 / 瓦当 / 滴水）+ 屋脊（正脊 / 垂脊 / 排山 / 戗脊 / 博脊 / 围脊）。
 *
 * 数据链与 Blender 一致：`getGridData` → 三条曲线 → 网格 → 逐面铺瓦；
 * `getRidgeData` → 脊件曲线 / 长度 → 沿曲线阵列脊件。
 * 网格本身不渲染（源码 `__drawTileGrid` 末尾 `hideObj(tileGrid)`），
 * 它只是瓦的定位骨架；画面里看到的是资产实例。
 *
 * `is_showTiles` 是这层的开关（源码 `buildRoof.py:4163` 里它还会强制拉起椽望，
 * 见 `BuildingInstanceView` 的 `showRafter`）。
 */
const TileLayer = memo(
  function TileLayer({ b }: { b: BData }) {
    const pts = useFieldMemo(b, getPurlinPos, SPEC_DEPS.getPurlinPos)
    const raft = useFieldMemo(b, (bb) => getRafterData(bb, pts), SPEC_DEPS.getRafterData, [pts])
    /** 有挑檐桁时檩位剖面去掉第 1 点（源码 `tile`/`ridge` 两条链同一口径） */
    const rafterPosOf = (bb: BData) => (resolveDougong(bb).extend > 1e-9 ? pts.slice(1) : pts)
    const grids = useFieldMemo(
      b,
      (bb) => getGridData(bb, raft, rafterPosOf(bb), getTileDim(bb)),
      SPEC_DEPS.getGridData,
      [pts, raft],
    )
    const ridge = useFieldMemo(
      b,
      (bb) => getRidgeData(bb, rafterPosOf(bb), pts, raft, getTileDim(bb)),
      SPEC_DEPS.getRidgeData,
      [pts, raft],
    )

    const batches = useMemo(() => {
      if (!grids.length) return null
      const dim = getTileDim(b)
      const meshes = grids.map((g) => buildTileMesh(g))
      // `bData.tile_width_real` 源码只在 X 向写一次，两山复用同一个值
      const xi = grids.findIndex((g) => g.direction === 'X')
      const wReal = tileWidthReal(meshes[xi >= 0 ? xi : 0])
      /**
       * 正脊脊筒的长度按「一个瓦垄宽」定。
       *
       * 翼角族（庑殿/歇山/腰檐）的瓦面网格依赖 `bData.roof_qiao_point`，而这个值
       * 只在预设/黄金样本里带着（web 端还没有算它的 spec 函数）。缺它时网格会退化
       * 成一列（`wReal` ≈ 0.1 m），照这个宽铺脊筒会铺成 50 多节 10 cm 的小段 ——
       * 此时回退到 `bData.tile_width_real`。
       */
      const narrow = wReal < dim.tileLength * 0.6
      const ridgeWidth = narrow && b.tile_width_real > 1e-6 ? b.tile_width_real : wReal
      const all: Record<string, Matrix4[]> = {}
      /** 跨界瓦：需要逐瓦切齐，不能用实例批次渲染 */
      const cut: CutTile[] = []
      /** 交汇处的脊件（垂脊/戗脊/围脊接头）：逐件切齐后单独合批渲染 */
      const cutRidge: RidgePiece[] = []
      /** 程序化板件（盝顶盖板）：无资产，单独用盒子渲染 */
      const boards: Matrix4[] = []
      const push = (node: string, m: Matrix4) => {
        if (node === BOARD_NODE) boards.push(m)
        else (all[node] ??= []).push(m)
      }
      // 戗脊线：前后坡瓦面与两山瓦面求交（源码 `__buildCornerRidgeCurve2`）。
      // 歇山与庑殿同走这一条求交线：`cornerCurveFrom` 的「整行前坡高于两山即停」
      // 门槛修好后，歇山自然止于山花下沿、末点贴博脊，不再有 |x| 塌到 0 的假点。
      // 早先「歇山求交退化到垂脊线（所有行同 x）」是旧实现的实测，已过期 —— 见
      // docs/63 §12 / §11。这条线同时用于 ① 戗脊摆件、② 两片瓦面裁剪界线。
      let cornerCurve: [number, number, number][] | undefined
      const cornerItem = ridge.find((r) => r.type === 'ridge_corner')
      if (cornerItem) {
        const yi = grids.findIndex((g) => g.direction === 'Y')
        if (yi >= 0) {
          cornerCurve = cornerCurveFrom(
            meshes[xi >= 0 ? xi : 0],
            meshes[yi],
            b.DK,
            dim.tileHeight,
          )
        }
      }
      /**
       * 翼角处两片瓦面互裁（源码 `__mergeTileObj` 的 DIFFERENCE / INTERSECT）。
       *
       * 两片瓦面各自都是完整矩形，不裁的话翼角会多出一大片「凭空伸出去的瓦」。
       * 界线取戗脊本身：
       *   · 庑殿 / 歇山 —— 求交曲线（就是脊线）；
       *   · 歇山兜底（求交少于 2 点时）—— 收山面（博脊所在 x）竖直到博脊端，再斜到檐角；
       *   前 / 后坡裁 `|x| ≤ 界线`，两山裁 `|x| ≥ 界线`。
       */
      let hipInner: ((absY: number) => number | null) | null = null
      let hipOuter: ((absY: number) => number | null) | null = null
      /** 逐瓦切齐用的界线：歇山吸附到山花线，与 `hipInner` 同口径 */
      let clipCurve: [number, number, number][] | undefined
      const eaveRow = meshes[xi >= 0 ? xi : 0]?.verts[0] ?? []
      let ax = 0
      let ay = 0
      for (const p of eaveRow) {
        ax = Math.max(ax, Math.abs(p[0]))
        ay = Math.max(ay, Math.abs(p[1]))
      }
      if (cornerCurve && cornerCurve.length >= 2) {
        if (cornerItem?.isXieshan) {
          /**
           * 歇山收山 < 檐步架时两山瓦面在第一架檩截断，求交戗脊停得比山花线靠内，
           * `hipBoundary` 的常量钳制会把近脊一条前坡瓦整片裁掉。裁剪界线取博脊
           * 所在的山花线（戗脊几何与三脊交汇不动），见 surface.ts。
           */
          const bs = ridge.find((r) => r.type === 'ridge_side')
          const gableX =
            bs && bs.type === 'ridge_side' && bs.curvePoints.length
              ? Math.min(...bs.curvePoints.map((p) => Math.abs(p[0])))
              : 0
          clipCurve = xieshanClipCurve(cornerCurve, gableX)
          const bnd = hipBoundary(clipCurve)
          hipInner = bnd
          hipOuter = bnd
        } else {
          const bnd = hipBoundary(cornerCurve)
          hipInner = bnd
          hipOuter = bnd
        }
      } else if (cornerItem?.isXieshan) {
        const bs = ridge.find((r) => r.type === 'ridge_side')
        const pts = bs && bs.type === 'ridge_side' ? bs.curvePoints : []
        if (pts.length) {
          const xg = Math.min(...pts.map((p) => Math.abs(p[0])))
          const yg = Math.max(...pts.map((p) => Math.abs(p[1])))
          hipInner = hipBoundary([
            [xg, 0, 0],
            [xg, yg, 0],
            [ax, ay, 0],
          ])
          hipOuter = () => xg
        }
      }
      grids.forEach((g, i) => {
        const mesh = meshes[i]
        const faces = buildTileFaces(mesh, g.flipNormal)
        const pieces = buildTilePieces(faces, mesh.cols, dim, wReal, g.flipNormal, g.isSimple)
        const isSideGrid = i === grids.findIndex((x) => x.direction === 'Y')
        const bound = isSideGrid ? hipOuter : hipInner
        let kept = pieces
        let cross: typeof pieces = []
        if (bound) {
          // 逐瓦裁剪（源码 `buildRooftile.py:978-994` 的 `addBisect` 口径）：
          // 瓦身跨在界线上的那批摘出来切齐，其余按侧别留 / 丢。
          // 旧实现只按瓦心判、整块留，瓦端露在戗脊外，形成阶梯锯齿。
          const split = splitPiecesByHip(
            pieces,
            bound,
            isSideGrid ? 'outer' : 'inner',
            dim.tileLength * 0.5,
          )
          kept = split.keep
          cross = split.cross
        }
        const mats = tileMatrices(kept, g.mirrorAxis, dim.tileScale)
        for (const k of ['flat', 'circular', 'eave', 'drip'] as TileKind[]) {
          for (const m of mats[k]) push(TILE_NODE[k], m)
        }
        if (!cross.length || !cornerCurve) return
        // 跨界瓦按镜像展开成世界矩阵，再按所在地求竖直切割平面（法向取该处戗脊切向）
        for (const sign of mirrorSigns(g.mirrorAxis)) {
          for (const pc of cross) {
            const m = tileMatrix(pc, sign, dim.tileScale)
            // 世界系水平两轴是 (x, z)（`up(x,y,z) = [x, z, y]`），高度在 y
            const plane = hipCutPlane(clipCurve ?? cornerCurve, m.elements[12], m.elements[14])
            if (!plane) continue
            cut.push({ kind: pc.kind, matrix: m, plane, keepInside: !isSideGrid })
          }
        }
      })
      /**
       * 前后檐垂脊上是否摆跑兽：源码 `paoshou_count > 0` 且屋顶不是歇山系
       * （歇山的垂脊止于山花下沿，兽前段属于戗脊，见 `__buildFrontRidge:1633`）。
       */
      const paoshouFront =
        b.roof_style !== ROOF_STYLE.XIESHAN && b.roof_style !== ROOF_STYLE.XIESHAN_JUANPENG
      /**
       * 盝顶/腰檐戗脊的截断面（源码 `__buildCornerRidge`）：
       * `pcut.x = 末椽位.x + 4DK − tile_width_real/2`
       * 而数据层 `ridgeCross.x = 末椽位.x + pillar_diameter/2`，所以
       * `pcut.x = ridgeCross.x − pillar_diameter/2 + 4DK − tile_width_real/2`。
       */
      const surroundItem = ridge.find((r) => r.type === 'ridge_surround') as
        | { type: 'ridge_surround'; ridgeCross: [number, number, number] }
        | undefined
      const twReal = b.tile_width_real > 1e-6 ? b.tile_width_real : ridgeWidth
      const ludingPcutX =
        surroundItem?.type === 'ridge_surround'
          ? surroundItem.ridgeCross[0] - b.pillar_diameter / 2 + 4 * b.DK - twReal / 2
          : undefined
      for (const pc of buildRidgePieces(ridge as RidgeItem[], dim, ridgeWidth, cornerCurve, {
        paoshouFront,
        ludingPcutX,
      })) {
        // 交汇处的几件带切割面：不能进 InstancedMesh（每件切口不同），单独合批
        if (pc.clips?.length) cutRidge.push(pc)
        else push(pc.node, pc.matrix)
      }
      return { all, cut, boards, cutRidge }
    }, [grids, ridge, b.DK, b.tile_scale])

    if (!batches) return null
    const idx = Math.min(Math.max(b.tile_color | 0, 0), TILE_COLORS.length - 1)
    // 剪边色：源码 `setGlazeStyle` 里脊件 / 跑兽 / 螭吻 / 滴水勾头吃 `tile_alt_color`，
    // 只有板瓦筒瓦吃 `tile_color`
    const alt = Math.min(Math.max(b.tile_alt_color | 0, 0), TILE_COLORS.length - 1)
    // 卷棚罗锅脊 + 山尖补筒：都从脊件里筛出需真弯的垂脊，沿曲线重映射真模型顶点。
    // 卷棚整段兽后弯到弧顶；山尖尖顶族只在中轴前一整件长处补一段弯到吻兽座。
    //
    const fronts = ridge.filter((r) => r.type === 'ridge_front') as ReturnType<typeof roundRidgeFronts>
    const roundFronts = roundRidgeFronts(fronts)
    const dim = getTileDim(b)
    const capFronts = capRidgeFronts(fronts, dim.tileScale)
    return (
      <group>
        {Object.entries(batches.all).map(([node, mats]) => (
          <AssetLoader
            key={node}
            node={node}
            matrices={mats}
            colorIndex={RIDGE_PIECE.test(node) ? alt : idx}
          />
        ))}
        {batches.cut.length > 0 && <CutTiles tiles={batches.cut} colorIndex={idx} />}
        {batches.cutRidge.length > 0 && <CutRidge pieces={batches.cutRidge} colorIndex={alt} />}
        {roundFronts.length > 0 && (
          <BentRidge name="bent.round" fronts={roundFronts} dim={dim} colorIndex={alt} build={buildBentRidgeGeometry} />
        )}
        {capFronts.length > 0 && (
          <BentRidge name="bent.cap" fronts={capFronts} dim={dim} colorIndex={alt} build={buildCapBentGeometry} />
        )}
        {batches.boards.length > 0 && <LudingBoards matrices={batches.boards} />}
      </group>
    )
  },
  (a, b) => bEqual(a.b, b.b, [...TILE_DEPS, 'tile_color', 'tile_alt_color']),
)

/**
 * 交汇处的脊件：按数据层给的竖直面逐件裁平后渲染。
 *
 * 与 `CutTiles` 同一套（`bisect.ts`）：`use_fill` 补断面，保证切开处不是张口的
 * 薄壳；负行列式实例先把 X 镜像烘进几何（同 `AssetLoader` / `clipGeometryByPlane`），
 * 否则切口与背面法线会发暗。
 *
 * 只有三条脊接头处的几件走这里（每栋 ≤ 十几个），其余脊件仍是 InstancedMesh。
 */
function CutRidge({ pieces, colorIndex }: { pieces: RidgePiece[]; colorIndex: number }) {
  const { scene } = useGLTF(TILE_ASSET_URL)
  const rendered = useMemo(() => {
    const buckets = new Map<string, { parts: BufferGeometry[]; material: Material }>()
    const ident = new Matrix4()
    for (const pc of pieces) {
      if (pc.node === BOARD_NODE) continue
      for (const part of tileAssetParts(scene, pc.node)) {
        let src = part.geometry
        let mat = pc.matrix
        if (mat.determinant() < 0) {
          src = mirrorGeometryX(src)
          mat = mat.clone().multiply(new Matrix4().makeScale(-1, 1, 1))
        }
        let g: BufferGeometry | null = null
        for (const c of pc.clips ?? []) {
          // 数据层 Z-up → three Y-up：`up(x,y,z) = [x, z, y]`（反射保号，半空间不变）
          const r = bisectGeometryStats(
            g ?? src,
            g ? ident : mat,
            { co: [c.co[0], c.co[2], c.co[1]], no: [c.no[0], c.no[2], c.no[1]] },
            c.keepPositive,
            { fill: true },
          )
          if (!r.geometry) {
            g = null
            break
          }
          g = r.geometry
        }
        if (!g) continue
        const key = `${part.material.uuid}|${g.getAttribute('uv') ? 'uv' : 'nouv'}`
        let bucket = buckets.get(key)
        if (!bucket) {
          bucket = { parts: [], material: part.material }
          buckets.set(key, bucket)
        }
        bucket.parts.push(g)
      }
    }
    const out: { geometry: BufferGeometry; material: Material }[] = []
    for (const bucket of buckets.values()) {
      const geometry =
        bucket.parts.length === 1 ? bucket.parts[0] : mergeGeometries(bucket.parts, false)
      if (!geometry) continue
      // 切出来的面里绕向与法线反向的那一撮：以法线为准翻回来（见 `fixWindingByNormals`）
      fixWindingByNormals(geometry)
      const base = bucket.material
      const glaze = base.name?.startsWith('Glaze') || base.name?.startsWith('RidgeBeast')
      const material = base.clone() as Material & { color?: { set: (c: string) => void } }
      if (glaze && colorIndex > 0) material.color?.set(TILE_COLORS[colorIndex] ?? TILE_COLORS[0])
      // 切开的端面朝切割面法向，双面渲染免得从侧面看穿
      material.side = DoubleSide
      out.push({ geometry, material })
    }
    return out
  }, [pieces, scene, colorIndex])
  if (!rendered.length) return null
  return (
    <>
      {rendered.map((r, i) => (
        <mesh
          key={i}
          name="ridge.cut"
          geometry={r.geometry}
          material={r.material}
          castShadow
          receiveShadow
        />
      ))}
    </>
  )
}

/**
 * 盝顶盖板（源码 `__addLudingBorad`）：无资产的素色板件，单位盒 + 世界矩阵，
 * 矩阵的基向量长度就是板的三边尺寸。
 *
 * 颜色按 `M_PAINT` 红漆取 `RAILING_RED` 同值（源码 `mat.paint(board, M_PAINT)`，
 * 与额枋/雀替同为红漆，不跟瓦色）。
 */
const BOARD_BOX = new BoxGeometry(1, 1, 1)

const LudingBoards = memo(function LudingBoards({ matrices }: { matrices: Matrix4[] }) {
  return (
    <group>
      {matrices.map((m, i) => (
        <mesh
          key={i}
          name="ridge.luding_board"
          geometry={BOARD_BOX}
          matrixAutoUpdate={false}
          ref={(o) => {
            if (!o) return
            o.matrix.copy(m)
            o.matrixWorldNeedsUpdate = true
          }}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial color={RAILING_RED} roughness={0.82} />
        </mesh>
      ))}
    </group>
  )
})

/**
 * 「脊件」节点名：正脊 / 垂脊 / 戗脊 / 博脊 / 围脊 / 排山 + 跑兽。
 *
 * 只是用来分流**颜色**（源码 `setGlazeStyle` 给脊件用 `tile_alt_color`、
 * 给瓦面用 `tile_color`），不影响几何与材质来源。
 */
const RIDGE_PIECE = /^(ridge_|paoshou_)/

/**
 * 单个资产批：等 glb 就绪后才挂 InstancedMesh。
 *
 * 材质是资产里那份 `Glaze.*` 的**克隆**，只改 color —— 形状（筒瓦的圆弧、
 * 瓦当的纹样、螭吻的鳞甲）与釉面贴图全部来自 `acaAssets.blend`。
 * `tile_color = 0`（黄琉璃）时连颜色都不动，直接用资产原色。
 *
 * 螭吻 / 套兽在 blend 里用的是各自的材质（`Chiwen.*` / `CornerDrainBeast.*`），
 * 不跟着瓦色走，否则会丢掉那几张贴图。
 */
function AssetLoader({
  node,
  matrices,
  colorIndex,
}: {
  node: string
  matrices: Matrix4[]
  colorIndex: number
}) {
  const { scene } = useGLTF(TILE_ASSET_URL)
  // 端头瓦（圆瓦当 tile_eave / 滴水 tile_drip / 端头盘子 ridge_end）有两个部件：
  // 槽 0 釉面 + 槽 1 的 tile_end 龙纹贴图。每个部件各建一批、共享同一批实例矩阵 ——
  // 只取第一个部件就会丢掉龙纹（这正是瓦当/滴水没龙纹的根因）。
  const parts = useMemo(() => tileAssetParts(scene, node), [scene, node])
  /**
   * 按手性拆批：负行列式的实例换成「镜像几何 + 正行列式矩阵」。
   *
   * 镜像件（`diag(-1)` 的那几片）如果把负行列式直接交给 `InstancedMesh`，
   * three 只按物体矩阵判断手性，实例级不管 —— 这些瓦的绕向被当成背面，
   * `DoubleSide` 再把法线翻一次，于是镜像的那几片按「朝内」着色（发暗、高光错位）。
   * 把镜像烘进几何后所有实例都是正行列式，法线与绕向重新自洽。
   */
  const split = useMemo(() => splitByHandedness(matrices), [matrices])
  // 每个部件的材质 / 镜像几何在顶层一次性算好（hooks 不能在循环里调用）
  const rendered = useMemo(
    () =>
      parts.map((part) => {
        // 只有 Glaze/RidgeBeast 吃瓦色；EndTile（龙纹）保持贴图本色，不随色号切
        const glaze =
          part.material.name?.startsWith('Glaze') ||
          part.material.name?.startsWith('RidgeBeast')
        let material: Material = part.material
        if (colorIndex > 0 && glaze) {
          const cloned = part.material.clone() as Material & { color?: { set: (c: string) => void } }
          cloned.color?.set(TILE_COLORS[colorIndex] ?? TILE_COLORS[0])
          cloned.side = DoubleSide
          material = cloned
        }
        const mirroredGeo = split.mirrored.length ? mirrorGeometryX(part.geometry) : null
        return { geometry: part.geometry, material, mirroredGeo }
      }),
    [parts, colorIndex, split.mirrored.length],
  )
  if (!rendered.length) return null
  return (
    <>
      {rendered.map((r, pi) => (
        <Fragment key={`${node}-${pi}`}>
          {split.proper.length > 0 && (
            <TileBatch
              name={`${node}.batch`}
              geometry={r.geometry}
              material={r.material}
              matrices={split.proper}
            />
          )}
          {r.mirroredGeo && split.mirrored.length > 0 && (
            <TileBatch
              name={`${node}.batch`}
              geometry={r.mirroredGeo}
              material={r.material}
              matrices={split.mirrored}
            />
          )}
        </Fragment>
      ))}
    </>
  )
}

/**
 * 翼角跨界瓦：逐瓦切齐后渲染。
 *
 * 源码 `buildRooftile.py:978-994` 在铺瓦时对跨过戗脊线的瓦逐个 `addBisect`（竖直面切齐、
 * `use_fill` 补端面），瓦端因此平齐在戗脊线下、由脊筒盖住。这里照同一口径：
 * 每片几何被切过的结果都不一样，不能进 `InstancedMesh`，所以把裁好的几何按
 * 「资产部件 + 材质」合并成少数几个 mesh（否则每栋楼几百个 draw call）。
 */
function CutTiles({ tiles, colorIndex }: { tiles: CutTile[]; colorIndex: number }) {
  const { scene } = useGLTF(TILE_ASSET_URL)
  const rendered = useMemo(() => {
    const buckets = new Map<string, { parts: BufferGeometry[]; material: Material }>()
    for (const t of tiles) {
      for (const part of tileAssetParts(scene, TILE_NODE[t.kind])) {
        const g = clipGeometryByPlane(part.geometry, t.matrix, t.plane, t.keepInside)
        if (!g) continue
        const key = `${part.material.uuid}|${g.getAttribute('uv') ? 'uv' : 'nouv'}|${g.getAttribute('normal') ? 'n' : 'nn'}`
        let bucket = buckets.get(key)
        if (!bucket) {
          bucket = { parts: [], material: part.material }
          buckets.set(key, bucket)
        }
        bucket.parts.push(g)
      }
    }
    const out: { geometry: BufferGeometry; material: Material }[] = []
    for (const bucket of buckets.values()) {
      const geometry =
        bucket.parts.length === 1 ? bucket.parts[0] : mergeGeometries(bucket.parts, false)
      if (!geometry) continue
      const base = bucket.material
      const glaze = base.name?.startsWith('Glaze') || base.name?.startsWith('RidgeBeast')
      const material = base.clone() as Material & { color?: { set: (c: string) => void } }
      if (glaze && colorIndex > 0) material.color?.set(TILE_COLORS[colorIndex] ?? TILE_COLORS[0])
      // 切开处是薄壳的开放边，双面渲染免得从断面看穿
      material.side = DoubleSide
      out.push({ geometry, material })
    }
    return out
  }, [tiles, scene, colorIndex])
  if (!rendered.length) return null
  return (
    <>
      {rendered.map((r, i) => (
        <mesh
          key={i}
          name="tile.cut"
          geometry={r.geometry}
          material={r.material}
          castShadow
          receiveShadow
        />
      ))}
    </>
  )
}

/**
 * 卷棚罗锅脊（兽后段）真弯渲染。
 *
 * 这段脊筒在源码里经 CURVE 修改器沿罗锅脊弯成弧、连续跨过弧顶；刚体实例会在
 * 弧顶露出朝天的方口。这里把 `ridge_back` 真模型顶点沿曲线重映射成连续弯筒
 * （见 bent-ridge.ts）。用普通 mesh 而非 InstancedMesh —— 变形后每片几何不同。
 */
function BentRidge({
  fronts,
  dim,
  colorIndex,
  build,
  name,
}: {
  fronts: ReturnType<typeof roundRidgeFronts>
  dim: ReturnType<typeof getTileDim>
  colorIndex: number
  build: typeof buildBentRidgeGeometry
  name: string
}) {
  const { scene } = useGLTF(TILE_ASSET_URL)
  const geos = useMemo(() => {
    const asset = bentRidgeGeometryAsset(scene)
    if (!asset) return []
    return fronts
      .map((it) => build(it, asset, dim))
      .filter((g): g is BufferGeometry => g !== null)
  }, [scene, fronts, dim, build])
  const material = useMemo(() => {
    const base = bentRidgeMaterial(scene)
    if (!base) return null
    const glaze =
      base.name?.startsWith('Glaze') || base.name?.startsWith('RidgeBeast')
    if (colorIndex <= 0 || !glaze) return base
    const m = base.clone() as Material & { color?: { set: (c: string) => void } }
    m.color?.set(TILE_COLORS[colorIndex] ?? TILE_COLORS[0])
    m.side = DoubleSide
    return m
  }, [scene, colorIndex])
  if (!material) return null
  return (
    <>
      {geos.map((g, i) => (
        <mesh key={i} name={`${name}.${i}`} geometry={g} material={material} />
      ))}
    </>
  )
}

/**
 * 白模 / 素模（性能模式，docs/58）。
 *
 * 做的事只有两件，都是「改观感换速度」：
 *   1. 场景里所有 mesh 的材质换成**同一个** Lambert 素色材质
 *      → 着色程序从十几个塌成 1 个、47 张彩画贴图不再采样、
 *        逐物体材质切换（217 种）全部消失；
 *   2. 关掉阴影贴图 → 省掉「整场几何再画一遍」的深度 pass。
 *
 * 为什么不是改 `Canvas shadows` 属性：那个 prop 只在 renderer 创建时生效，
 * 运行中改不会重新应用。这里直接操作 `gl.shadowMap`，并把原材质存起来
 * 以便一键还原（不 dispose：那些材质归 `useGLTF` 缓存，销毁会连累别的实例）。
 *
 * 换材质而不是 `scene.overrideMaterial`：后者会把网格线 / 翼角定位线
 * （Line / LineSegments）一起换成面材质，直接画不出来。
 */
const CLAY_COLOR = '#d9d6cf'

/**
 * 只替换**建筑构件**的材质。drei 的 `Grid` 用 ShaderMaterial、翼角定位线
 * （`Line2` 继承自 Mesh）用 LineMaterial —— 它们同样是 `isMesh`，
 * 一起换成面材质会让网格和定位线画不出来/画成灰面。
 */
const CLAY_REPLACEABLE = new Set([
  'MeshStandardMaterial',
  'MeshPhysicalMaterial',
  'MeshPhongMaterial',
  'MeshLambertMaterial',
  'MeshBasicMaterial',
])

function isClayReplaceable(m: Material): boolean {
  return CLAY_REPLACEABLE.has(m.type)
}

/**
 * 静态场景阴影：阴影贴图只在**场景内容变化**时重算（docs/59 §6.1）。
 *
 * three 默认 `shadowMap.autoUpdate = true` —— 每帧把所有 `castShadow` 对象
 * 再画进阴影贴图。本场景是静态建筑（无动画）、方向光固定、且**阴影结果与相机无关**
 * （平行光正投影），所以转视角时每帧重算一遍完全是浪费：545 个 mesh 的阴影 pass
 * 等于每帧多画半场几何。这是「转视角掉帧」最常见的成因。
 *
 * 何时需要重算（两条独立的触发）：
 *   ① 参数变更（`rev` = BData）—— 构件会重建，形状变了
 *   ② 场景结构/资产变化 —— 用「几何数 + 子节点数 + 纹理数」做廉价签名，
 *      每帧只比较一次字符串，不做 traverse。资产是异步落地的，必须有这条兜底。
 *
 * 不改观感：静态场景的阴影贴图内容本来就不随时间变，只是不再重复计算。
 */
function StaticShadow({ rev }: { rev: unknown }) {
  const { gl, scene } = useThree()
  const sig = useRef('')
  /** 诊断出口：累计「阴影重算次数」，用来证明静止时不再每帧重算 */
  const bump = () => {
    gl.shadowMap.needsUpdate = true
    const w = window as unknown as { __shadowUpdates?: number }
    w.__shadowUpdates = (w.__shadowUpdates ?? 0) + 1
  }
  useEffect(() => {
    const prev = gl.shadowMap.autoUpdate
    gl.shadowMap.autoUpdate = false
    bump()
    return () => {
      gl.shadowMap.autoUpdate = prev
    }
  }, [gl])
  // ① 参数变更：setState 之后 React 会先完成 commit，再进入下一帧渲染，
  //    所以这里置的 needsUpdate 正好作用于重建后的几何。
  useEffect(() => {
    gl.shadowMap.needsUpdate = true
    const w = window as unknown as { __shadowUpdates?: number }
    w.__shadowUpdates = (w.__shadowUpdates ?? 0) + 1
  }, [gl, rev])
  // ② 结构/资产变化兜底
  useFrame(() => {
    const s = `${gl.info.memory.geometries}|${gl.info.memory.textures}|${scene.children.length}`
    if (s !== sig.current) {
      sig.current = s
      bump()
    }
  })
  return null
}

/** 找场景里那个投影平行光。`traverse` 回调给的是 Object3D，这里显式收窄。 */
function findShadowLight(scene: Object3D): DirectionalLight | null {
  let found: DirectionalLight | null = null
  scene.traverse((o) => {
    const l = o as unknown as DirectionalLight
    if (!found && l.isDirectionalLight && l.castShadow) found = l
  })
  return found
}

/** 阴影贴图边长（docs/59 §6.5）。静态阴影下这笔填充只在重建时付一次。 */
/** 阴影贴图边长：低端机 1024²（1/4 填充），中高端 2048²（docs/59 §6.5） */
const SHADOW_MAP_SIZE = (typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 2) <= 4) ? 1024 : 2048
/** 包围盒外扩：避免边缘构件正好压在视锥边界上被切掉阴影 */
const SHADOW_PAD = 1.08

/**
 * 阴影相机自适应（docs/59 §6.5）
 *
 * 问题：`<directionalLight castShadow />` 不写相机参数时用的是 three 默认
 * `OrthographicCamera(-5, 5, 5, -5, 0.5, 500)` —— 视锥只有 10 × 10 m。
 * 本建筑实测世界包围盒 15.2 × 9.2 × 13.4 m，光源空间需要 x 跨 19.9 m、y 跨 21.5 m，
 * 于是**约 77% 的构件根本投不出影子**（边缘一片干净，中间才有影）。
 *
 * 做法：每次几何变化（同 `StaticShadow` 的 `rev` 信号，外加资产异步落地的结构签名）时，
 * 把场景包围盒的 8 个角点变换到光源空间，按其投影范围设 left/right/top/bottom，
 * 深度收到实际 near/far。视锥跟着建筑长，切屋顶形式 / 加抱厦都不会再退回默认值。
 *
 * 不改变构件本身，只改「阴影覆盖到哪儿」。
 */
function ShadowFit({ rev }: { rev: unknown }) {
  const { gl, scene } = useThree()
  const revRef = useRef<unknown>(Symbol('init'))
  const structRef = useRef('')
  const keyRef = useRef('')

  useFrame(() => {
    const struct = `${gl.info.memory.geometries}|${gl.info.memory.textures}|${scene.children.length}`
    if (rev === revRef.current && struct === structRef.current) return
    revRef.current = rev
    structRef.current = struct

    const light = findShadowLight(scene)
    if (!light) return
    const shadow = light.shadow

    // 场景包围盒：排除网格地面（drei Grid 的 ShaderMaterial，80 × 80 会污染）
    // 与线框；InstancedMesh 的 boundingBox 是缓存值，改过矩阵必须重算。
    scene.updateMatrixWorld(true)
    const box = new Box3()
    scene.traverse((o) => {
      const m = o as unknown as Mesh & { isInstancedMesh?: boolean }
      if (!m.isMesh || !m.geometry) return
      const mats = Array.isArray(m.material) ? m.material : [m.material]
      if (mats.some((mt) => mt && (mt.type === 'ShaderMaterial' || mt.type === 'LineMaterial')))
        return
      if (m.isInstancedMesh) (m as unknown as InstancedMesh).computeBoundingBox()
      box.expandByObject(m as unknown as Mesh)
    })
    if (box.isEmpty()) return

    // 光源空间投影：相机就在光源位置看向 target，所以偏移量直接取自变换后的角点
    const cam = shadow.camera
    cam.position.copy(light.position)
    cam.lookAt(light.target.position)
    cam.updateMatrixWorld(true)
    const inv = cam.matrixWorldInverse
    const v = new Vector3()
    let xMin = Infinity
    let xMax = -Infinity
    let yMin = Infinity
    let yMax = -Infinity
    let zMin = Infinity
    let zMax = -Infinity
    for (let i = 0; i < 8; i++) {
      v.set(
        i & 1 ? box.max.x : box.min.x,
        i & 2 ? box.max.y : box.min.y,
        i & 4 ? box.max.z : box.min.z,
      ).applyMatrix4(inv)
      if (v.x < xMin) xMin = v.x
      if (v.x > xMax) xMax = v.x
      if (v.y < yMin) yMin = v.y
      if (v.y > yMax) yMax = v.y
      if (v.z < zMin) zMin = v.z
      if (v.z > zMax) zMax = v.z
    }

    const cx = (xMin + xMax) / 2
    const cy = (yMin + yMax) / 2
    const hx = ((xMax - xMin) / 2) * SHADOW_PAD
    const hy = ((yMax - yMin) / 2) * SHADOW_PAD
    const near = Math.max(0.1, -zMax - 1)
    const far = -zMin + 1

    // 只在真的需要时改投影 + 重建贴图：拖动滑块时 rev 每帧都变，但多数参数的
    // 改动不足以改变包围盒，没必要反复重建 2048² 阴影贴图。
    const key = [cx, cy, hx, hy, near, far].map((n) => n.toFixed(3)).join('|')
    if (key === keyRef.current) return
    keyRef.current = key

    cam.left = cx - hx
    cam.right = cx + hx
    cam.bottom = cy - hy
    cam.top = cy + hy
    cam.near = near
    cam.far = far
    cam.updateProjectionMatrix()

    if (shadow.mapSize.x !== SHADOW_MAP_SIZE || shadow.mapSize.y !== SHADOW_MAP_SIZE) {
      shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE)
      // 运行中改 mapSize 不会重建已生成的贴图，必须释放让它按新尺寸重来
      shadow.map?.dispose()
      shadow.map = null
    }
    gl.shadowMap.needsUpdate = true
    const w = window as unknown as { __shadowUpdates?: number }
    w.__shadowUpdates = (w.__shadowUpdates ?? 0) + 1
  })

  return null
}

function ClayMode({ on, rev }: { on: boolean; rev: unknown }) {
  const { scene, gl } = useThree()
  const clay = useMemo(
    () =>
      new MeshLambertMaterial({
        color: CLAY_COLOR,
        // 挤出体（仔角梁 / 翼角飞椽）本来就是双面渲染，素模统一双面免得露洞
        side: DoubleSide,
      }),
    [],
  )
  const saved = useRef(new Map<string, Material | Material[]>())
  /**
   * 裁剪感知的素模材质缓存：key = 裁剪签名（`spliceKey` / `acaSpliceCode`），
   * value = 继承同一套裁剪状态的素模材质。
   *
   * 旧实现把所有 mesh 一律换成**同一个**裸 clay 材质，裁剪面与 `spliceKey`
   * 一起被抹掉；`ClipGroup` 每 8 帧又把它 clone 回来挂裁剪面，两边反复拉锯：
   * 每次 clone + `needsUpdate` 都触发一批 shader 重编译，素模反而比彩色更卡，
   * 且截图里两个屋面互穿、看起来像布尔没算完（用户实测）。
   *
   * 现在给每个裁剪组**只建一份**带同款裁剪的 clay 变体：`ClipGroup` / `SpliceGroup`
   * 扫到时 `spliceKey` 已匹配，直接跳过，不再 clone；静止时零重编译。
   * 同时素模也正确保留拼接裁剪，不再互穿。
   */
  const clayVariants = useRef(new Map<string, Material>())
  const sig = useRef('')

  const clayFor = useCallback(
    (src: Material): Material => {
      const meta = src as Material & {
        userData: { spliceKey?: string; acaSpliceCode?: string }
        clipIntersection?: boolean
        clipShadows?: boolean
      }
      const key = meta.userData?.spliceKey ?? meta.userData?.acaSpliceCode ?? ''
      if (!key) return clay
      let m = clayVariants.current.get(key)
      if (m) return m
      const m2 = clay.clone()
      m2.clippingPlanes = src.clippingPlanes
      m2.userData = { ...src.userData, acaClay: true }
      m = m2
      // `SpliceGroup` 的着色器裁剪靠 onBeforeCompile 注入（带 acaSpliceCode 标记），必须一起继承
      if (meta.userData?.acaSpliceCode) {
        m2.onBeforeCompile = src.onBeforeCompile
        m2.customProgramCacheKey = src.customProgramCacheKey
      }
      clayVariants.current.set(key, m)
      return m
    },
    [clay],
  )

  const apply = useCallback(() => {
    scene.traverse((o) => {
      const m = o as Mesh
      if (!m.isMesh || !m.material) return
      const cur = m.material
      const list = Array.isArray(cur) ? cur : [cur]
      // 网格 / 定位线 / 自定义着色器保持原样，只换建筑构件
      if (!list.every(isClayReplaceable)) return
      const first = list[0] as Material & { userData?: { acaClay?: boolean } }
      // 已是素模材质（含裁剪变体）就跳过 —— 这是打断拉锯的关键
      if (first.userData?.acaClay || cur === clay) return
      if (!saved.current.has(m.uuid)) saved.current.set(m.uuid, cur)
      m.material = Array.isArray(cur) ? cur.map(clayFor) : clayFor(cur)
    })
  }, [scene, clay, clayFor])

  const restore = useCallback(() => {
    scene.traverse((o) => {
      const m = o as Mesh
      if (!m.isMesh) return
      const prev = saved.current.get(m.uuid)
      if (!prev) return
      m.material = prev
      for (const x of Array.isArray(prev) ? prev : [prev]) x.needsUpdate = true
    })
    saved.current.clear()
    for (const m of clayVariants.current.values()) m.dispose()
    clayVariants.current.clear()
    sig.current = ''
  }, [scene])

  useEffect(() => {
    gl.shadowMap.enabled = !on
    gl.shadowMap.needsUpdate = true
    // rev 变了（参数改动 → 整栋重建）要重新扫一遍：新 mesh 带的是原材质
    if (on) apply()
    else restore()
  }, [on, rev, apply, restore, gl])

  /**
   * 只在场景结构真的变化时补扫（异步 GLB 落地 / 参数重建），静止时每帧仅比一个字符串。
   * 旧实现每 500 ms 无条件全场景 traverse + `clay.needsUpdate`，静止也在反复编译 shader。
   */
  useFrame(() => {
    if (!on) return
    const s = `${gl.info.memory.geometries}|${gl.info.memory.textures}|${scene.children.length}`
    if (s === sig.current) return
    sig.current = s
    apply()
  })

  // 阴影开关跟着 on 走。旧版在 cleanup 里无条件设回 true，React StrictMode
  // 的双调用会在素模仍开启时把阴影重新打开 —— 实测素模下 shadowMap.enabled=true、
  // 每帧多画一遍阴影 pass（draw call 比彩色还高）。这里改为 render 阶段同步，
  // 不设 cleanup：Canvas 卸载时整个 renderer 一起销毁，无需手动恢复。
  useLayoutEffect(() => {
    gl.shadowMap.enabled = !on
  }, [gl, on])

  return null
}

export function Stage({
  b,
  instances,
  onPickPillar,
  picked,
  onMissPick,
  clay = false,
}: {
  b: BData
  instances?: BuildingInstance[]
  /** 点选柱位（踏跺：选两根相邻檐柱 → 加/删台阶） */
  onPickPillar?: (id: string) => void
  picked?: string[]
  /** 点空白处（取消点选） */
  onMissPick?: () => void
  /** 白模（素色 + 关阴影），性能优先 */
  clay?: boolean
}) {
  // 单栋实例：b 本身要传下去（构件按字段各自缓存），但 netX/netY 只在柱网字段变化时重算
  const grid = useFieldMemo(b, getFloorGrid, SPEC_DEPS.getFloorGrid)
  const solo = useMemo<BuildingInstance[]>(
    () => [
      {
        id: 'main',
        name: 'main',
        b,
        netX: grid.netX,
        netY: grid.netY,
        location: [0, 0, 0],
        rotation: [0, 0, 0],
        comboType: b.combo_type,
      },
    ],
    [b, grid, b.combo_type],
  )
  const list = instances?.length ? instances : solo
  /** 勾连搭裁剪面（组合才有；单体返回 [null]） */
  const cuts = useMemo(() => computeSpliceCuts(list), [list])

  /** 组合建筑包围盒 → 相机位置 / 观察点，避免抱厦、楼阁跑到画面外 */
  const view = useMemo(() => {
    const box = new Box3()
    for (const inst of list) {
      const pts = getPurlinPos(inst.b)
      const hx = Math.max(
        ...inst.netX.map(Math.abs),
        ...pts.map((p) => Math.abs(p.x)),
        inst.b.platform_extend,
      )
      const hy = Math.max(
        ...inst.netY.map(Math.abs),
        ...pts.map((p) => Math.abs(p.y)),
        inst.b.platform_extend,
      )
      const top = inst.location[2] + roofOrigin(inst.b) + Math.max(...pts.map((p) => p.z))
      const q = instanceQuaternion(inst.rotation)
      const pos = new Vector3(...up(...inst.location))
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          for (const z of [-0.2, top + 0.5]) {
            const v = new Vector3(sx * hx, z, sy * hy).applyQuaternion(q).add(pos)
            box.expandByPoint(v)
          }
        }
      }
    }
    if (box.isEmpty()) {
      return { camera: [13, 11, 16] as [number, number, number], target: [0, 4.6, 0] as [number, number, number] }
    }
    const c = box.getCenter(new Vector3())
    const s = box.getSize(new Vector3())
    const d = Math.max(s.x, s.y, s.z, 8) * 1.15
    return {
      camera: [c.x + d * 0.85, c.y + d * 0.55, c.z + d] as [number, number, number],
      target: [c.x, c.y, c.z] as [number, number, number],
    }
  }, [list])

  return (
    <Canvas
      /* R3F 每次 Canvas 渲染都会用 shadows prop 重置 gl.shadowMap.enabled，
         所以素模必须从这个 prop 层关，光在 ClayMode 里写 gl 会被覆盖回去 */
      shadows={!clay}
      camera={{ position: view.camera, fov: 34 }}
      /* 诊断出口：控制台/无头脚本可以遍历 `window.__scene` 核对象数与材质 */
      onCreated={({ scene }) => {
        ;(window as unknown as { __scene: unknown }).__scene = scene
      }}
      /**
       * 像素比自适应：DPR=2 在高分屏上是 4 倍片元量，低端集显/软件渲染直接卡死。
       * 这里按硬件并发数分档 —— 低端机锁 1，中端 1.25，高端才放开到 1.5。
       * 原来的 [1,2] 对静态建筑没有观感收益（没有细线需要 2× 采样），纯属浪费。
       */
      dpr={pickDpr()}
      onPointerMissed={() => onMissPick?.()}
    >
      <color attach="background" args={['#cfd8de']} />
      <ClayMode on={clay} rev={b} />
      <StaticShadow rev={b} />
      <ShadowFit rev={b} />
      <hemisphereLight args={['#ffffff', '#8d8375', 1.1]} />
      <directionalLight position={[9, 14, 7]} intensity={2.1} castShadow />
      <directionalLight position={[-8, 6, -9]} intensity={0.5} />
      <CameraRig view={view} />
      <Grid
        args={[80, 80]}
        cellSize={1}
        cellColor="#b3bfc7"
        sectionSize={5}
        sectionColor="#93a2ac"
        fadeDistance={46}
        infiniteGrid
        position={[0, -0.13, 0]}
      />
      {/*
        诊断出口：`window.__prof` 累计场景子树每次 commit 的耗时（React Profiler）。
        只为量化「参数一变整棵树重渲多久」，不参与渲染逻辑，开销只有一次回调。
        用时：`node scripts/analyze/diag-perf.mjs`；也可在控制台读 `__prof`。
      */}
      <Profiler id="scene" onRender={profOnRender}>
        {list.map((inst, i) => (
          <BuildingInstanceView
            key={inst.id}
            inst={inst}
            cut={cuts[i] ?? null}
            order={i}
            // 组合建筑有多套柱网，柱位 ID 无法跨实例消歧 → 只在单体下开放点选
            onPickPillar={list.length === 1 && i === 0 ? onPickPillar : undefined}
            picked={list.length === 1 && i === 0 ? picked : undefined}
          />
        ))}
      </Profiler>
      <OrbitControls makeDefault target={view.target} maxPolarAngle={Math.PI / 2.05} />
    </Canvas>
  )
}

export const STAGE_BDATA = DEFAULT_BDATA
