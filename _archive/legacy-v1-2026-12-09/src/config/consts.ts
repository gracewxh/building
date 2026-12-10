/**
 * 清《工程做法则例》权衡表（移植自 ACA Builder / const.py）
 * ---------------------------------------------------------------
 * 约定：
 *  - DK = 斗口（默认 0.08 m）
 *  - PD = 柱径 = 6 DK（清式檐柱径六斗口）
 *  - 所有 `*Dk` 均为斗口倍数，`*Pd` 为柱径倍数
 *  - 注释里标了原书页码的条目，与 const.py 完全一致，不要随意改
 */

export const DK_DEFAULT = 0.08

/** 常用倍数（斗口为单位） */
export const K = {
  /** 檐柱 */
  PILLAR_D_EAVE: 6, // 檐柱径
  PILLAR_H_EAVE: 57, // 檐柱高
  PILLAR_D_JIN: 6.6, // 金柱径
  /** 枋类 */
  EFANG_LARGE_H: 6, // 大额枋高
  EFANG_LARGE_Y: 4.8, // 大额枋厚
  EFANG_SMALL_H: 4,
  EFANG_SMALL_Y: 3.2,
  PINGBANFANG_H: 2, // 平板枋高
  PINGBANFANG_Y: 3.5, // 平板枋宽
  BAWANGQUAN_H: 0.8, // 霸王拳（马炳坚 p163）
  BAWANGQUAN_Y: 0.5,
  BOARD_YOUE_H: 2, // 由额垫板
  BOARD_YOUE_Y: 1,
  BOARD_YANHENG_H: 4.8, // 檐桁垫板
  BOARD_HENG_Y: 1.5,
  /** 斗科 */
  DOUGONG_SPAN: 11, // 攒当：十一斗口（清式定例）
  /** 桁檩 */
  HENG_TIAOYAN_D: 4, // 挑檐桁径（梁思成数据）
  HENG_COMMON_D: 4, // 正心桁径
  HENG_EXTEND: 4 * 2.6, // 桁檩出梢
  FUJIMU_D: 4, // 扶脊木径
  /** 椽飞 */
  YANCHUAN_EX: 14, // 檐椽平出
  FLYRAFTER_EX: 7, // 飞椽平出
  YUANCHUAN_D: 1.5, // 圆椽径
  FLYRAFTER_H: 1.5, // 飞椽高
  FLYRAFTER_Y: 1.5, // 飞椽厚
  WANGBAN_H: 0.5, // 望板厚
  /** 角梁 */
  JIAOLIANG_H: 4,
  JIAOLIANG_Y: 3,
  /** 大连檐：高 = 2 椽径（含瓦口），宽 = 1 椽径 */
  DALIANYAN_H: 3,
  DALIANYAN_Y: 1.5,
  /** 散水宽 */
  SANSHUI_WIDTH: 20,
  /** 梁架 */
  GABELBEAM_HEIGHT: 6.5, // 趴梁高（马炳坚 p9）
  GABELBEAM_DEPTH: 5.2,
  /** 瓦作 */
  ROOFMUD_H: 2.5, // 灰背层
  EAVETILE_EX: 2, // 瓦当出檐
  TILE_OVERLAP: 0.6,
  /** 台基 */
  PLATFORM_HEIGHT_PD: 2, // 台明高（柱径倍数）
  PLATFORM_EXTEND_PD: 2.4, // 台基下檐出（柱径倍数）
  STEP_RATIO: 2, // 踏跺宽高比（梁思成）
  /** 墙 */
  SHANQIANG_WIDTH: 9, // 山墙厚（1.5 柱径）
  WALL_DEPTH_PD: 1.5, // 槛墙厚
  /** 门窗槛框（柱径倍数，来自马炳坚/汤崇平） */
  KAN_DOWN_HEIGHT_PD: 0.8,
  KAN_UP_HEIGHT_PD: 0.5,
  KAN_MID_HEIGHT_PD: 0.5,
  TABAN_HEIGHT_PD: 0.375,
  /** 卷棚 */
  JUANPENG_SPAN: 12, // 两根脊桁间距（3×4DK）
  JUANPENG_PUMP: 4, // 瓦作囊
  /** 举架 */
  LIFT_SMALL: [0.5, 0.65, 0.75, 0.9], // 清则例推荐
  LIFT_DEFAULT: [0.5, 0.7, 0.8, 0.9], // 梁思成图纸
  LIFT_BIG: [0.5, 1, 1.5, 2], // 亭子
  LIFT_FLAT: [1, 1, 1, 1],
} as const

/** 开间宽（斗口）：全部是 11 的倍数，保证斗科攒当自动对齐 */
export const BAY_SPANS_DK = {
  ming: 77, // 明间 7 攒
  ci: 66, // 次间 6 攒
  shao: 55, // 梢间 5 攒
  jin: 44, // 尽间 4 攒
} as const

/** 台基/踏跺（m） */
export const PLATFORM = {
  STEP_HEIGHT: 0.16, // 阶条石/上基石/中基石（刘大可 p418）
  STEP_SIDE_WIDTH: 0.15, // 垂带占踏跺宽比
  GROUND_BORDER: 0.05, // 土衬金边（刘大可 p377）
  PILLARBASE_HEIGHT: 0.3, // 柱顶石高
  PILLARBASE_WIDTH: 2, // 柱顶石边长（柱径倍数）
  PILLARBASE_POPUP: 0.02, // 柱顶石露明
} as const

/**
 * 斗科尺寸表（单位：斗口）
 * 数据来源与口径：
 *  - 踩数、出跳按清式"每跳三斗口"定例推算；
 *  - 总高按"坐斗 2 斗口 + 每跳 2 斗口 + 上层栱升 1.4 斗口"估算，
 *    并用 ACA 资产库实测值校核（一斗三升实测 3.6 斗口，见 docs/01-构件盘点.md）；
 *  - 若换成 Blender 精确模型，只需改变这里的高度/出跳，布局与屋面会自动跟随。
 */
export const DOUGONG_TABLE = {
  yidousansheng: {
    key: 'yidousansheng',
    name: '一斗三升',
    caiName: '无踩（不出跳）',
    qiao: 0,
    ang: 0,
    cai: 1,
    heightDk: 3.6,
    outDk: 0,
    assetPrefix: '一斗三升',
  },
  doukouDanAng: {
    key: 'doukouDanAng',
    name: '斗口单昂',
    caiName: '三踩单昂',
    qiao: 0,
    ang: 1,
    cai: 3,
    heightDk: 5.6,
    outDk: 3,
    assetPrefix: '斗口单昂',
  },
  danqiaoDanAng: {
    key: 'danqiaoDanAng',
    name: '单翘单昂',
    caiName: '五踩单翘单昂',
    qiao: 1,
    ang: 1,
    cai: 5,
    heightDk: 7.4,
    outDk: 6,
    assetPrefix: '单翘单昂',
  },
  doukouZhongAng: {
    key: 'doukouZhongAng',
    name: '斗口重昂',
    caiName: '五踩重昂',
    qiao: 0,
    ang: 2,
    cai: 5,
    heightDk: 7.8,
    outDk: 6,
    assetPrefix: '斗口重昂',
  },
  danqiaoZhongAng: {
    key: 'danqiaoZhongAng',
    name: '单翘重昂',
    caiName: '七踩单翘重昂',
    qiao: 1,
    ang: 2,
    cai: 7,
    heightDk: 9.6,
    outDk: 9,
    assetPrefix: '单翘重昂',
  },
} as const

export type DougongTypeKey = keyof typeof DOUGONG_TABLE

export const ROOF_LABEL: Record<string, string> = {
  wudian: '庑殿',
  xieshan: '歇山',
  xuanshan: '悬山',
  yingshan: '硬山',
  luding: '盝顶',
}

export const DOUGONG_LABEL: Record<string, string> = {
  yidousansheng: '一斗三升',
  doukouDanAng: '斗口单昂',
  danqiaoDanAng: '单翘单昂',
  doukouZhongAng: '斗口重昂',
  danqiaoZhongAng: '单翘重昂',
}

export const WALL_LABEL: Record<string, string> = {
  wall: '墙体',
  geshan: '隔扇',
  kanchuang: '槛窗',
}
