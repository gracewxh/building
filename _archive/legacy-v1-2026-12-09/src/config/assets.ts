/**
 * 资源清单：类型键 → .glb 文件
 * ---------------------------------------------------------------
 * 全部路径集中在这里，替换模型只改这一个文件，代码不动。
 *
 * 三个关键字段：
 *  - standardDoukou：该模板建模时假定的斗口（m）。实测：补间/转角斗栱的节点烘焙了
 *    scale=0.625，对应 0.05 m 斗口；若不剥离烘焙变换则原始顶点在 0.08 m 斗口空间。
 *    这里统一按"剥离烘焙变换后的原始几何"计，故 standardDoukou = 0.08。
 *  - pivot：'origin' 保留建模原点（斗科原点在坐斗底心，勿改为 bbox 中心，
 *    否则出跳会偏心）；'base-center' 用包围盒底面中心（适合梁架等对称件）。
 *  - trim：整攒+镜像副本被一起导出的 .glb，用裁剪盒只留中心那一攒，
 *    单位与顶点原始单位相同（m，标准斗口空间）。
 */

import type { AssetKey, DougongType } from '../types'

export interface AssetSpec {
  /** 相对 public 的文件路径（必须以 / 开头） */
  file: string
  /** 模板建模时的斗口（m） */
  standardDoukou: number
  /** 原点归一化方式 */
  pivot: 'origin' | 'base-center'
  /** 裁剪盒半宽、半深（原始单位 m）。用于剔除镜像副本/合并的长枋 */
  trim?: [number, number]
  /** 绕 Y 轴修正角（弧度）：让模板出跳方向对齐本地 +Z */
  yaw?: number
  /** 该模型实际代表的斗科形制（形制不匹配时上层走程序化，避免张冠李戴） */
  dougongType?: DougongType
  /** 记录：这个文件是怎么来的 / 有什么坑 */
  note: string
}

export const ASSET_MANIFEST: Record<AssetKey, AssetSpec | null> = {
  /** 平身科（补间斗栱）。实测：单攒 0.528×0.288×0.26，含 z=-5.41 处的镜像副本，必须 trim */
  'dougong.fillgap': {
    file: '/models/dougong-fillgap.glb',
    standardDoukou: 0.08,
    pivot: 'origin',
    trim: [0.45, 0.55],
    dougongType: 'yidousansheng',
    note: '源文件 补间斗栱.glb。一斗三升形制，实测单攒 6.6×3.6×3.25 斗口；x/z 各有镜像副本，已用 trim 裁掉。',
  },

  /** 角科（转角斗栱）。实测单件 0.803×0.506×0.803（10.0×6.3×10.0 斗口），无副本 */
  'dougong.corner': {
    file: '/models/dougong-corner.glb',
    standardDoukou: 0.08,
    pivot: 'origin',
    dougongType: 'yidousansheng',
    note: '源文件 转角斗栱.002.glb。原点在角柱中心，四向出跳，无需裁剪。',
  },

  /**
   * 柱头科。当前素材里没有独立的柱头科导出，先用平身科代替 ——
   * 真实柱头科要宽一档（承桃尖梁），落地时把单独导出件放进来即可。
   */
  'dougong.pillar': {
    file: '/models/dougong-fillgap.glb',
    standardDoukou: 0.08,
    pivot: 'origin',
    trim: [0.45, 0.55],
    dougongType: 'yidousansheng',
    note: '⚠ 缺独立柱头科，暂以平身科代用（会偏窄）。替换：导出「<类型>.柱头科」后改此处路径。',
  },

  /** 梁架（亭子桁架）。仅作参考/替换接口，默认不参与大殿装配 */
  'beam.frame': {
    file: '/models/beam-frame.glb',
    standardDoukou: 0.08,
    pivot: 'base-center',
    note: '源文件 桁架.glb（四角亭梁架，3.82×2.12×3.82 m）。与大殿梁架形制不同，作参考件保留。',
  },

  /** 以下为脊兽类：素材库里有对象（Chiwen / VerticalRidgeBeast / CornerDrainBeast / PagodaTop / 0-Immortal…），
   *  但尚未单独导出 .glb。缺失时走程序化简化几何，保留同键替换接口。 */
  'ridge.chiwen': null,
  'ridge.chuishou': null,
  'ridge.taoshou': null,
  'ridge.baoDing': null,
  'ridge.paoshou': null,
}

/** 斗科类型 → 资产键（角科/柱头科由布局层决定，这里只给平身科） */
export const DOUGONG_ASSET_BY_TYPE = {
  yidousansheng: 'dougong.fillgap',
  doukouDanAng: 'dougong.fillgap',
  danqiaoDanAng: 'dougong.fillgap',
  doukouZhongAng: 'dougong.fillgap',
  danqiaoZhongAng: 'dougong.fillgap',
} as const

/** 导出/界面展示用：模板中文名 */
export const ASSET_LABEL: Record<AssetKey, string> = {
  'dougong.pillar': '柱头科',
  'dougong.fillgap': '平身科',
  'dougong.corner': '角科',
  'beam.frame': '梁架（参考）',
  'ridge.chiwen': '正吻',
  'ridge.chuishou': '垂兽',
  'ridge.taoshou': '套兽',
  'ridge.baoDing': '宝顶',
  'ridge.paoshou': '走兽',
}
