/**
 * 自动生成：scripts/analyze/probe-spec-deps.ts —— 请勿手改
 * ---------------------------------------------------------------------------
 * 各 spec 函数实际读取的 BData 字段（Proxy 拦截 50 个 golden 样本取并集）。
 * 渲染层用这份表做细粒度 useMemo：只有相关字段变化才重算对应派生数据。
 *
 * 重新生成：npx tsx scripts/analyze/probe-spec-deps.ts
 */
import type { BData } from './bdata'

export const SPEC_DEPS: Record<string, readonly (keyof BData)[]> = {
  getFloorGrid: ['x_1', 'x_2', 'x_3', 'x_4', 'x_rooms', 'y_1', 'y_2', 'y_3', 'y_rooms'],
  getPurlinPos: ['DK', 'dg_extend', 'dg_height', 'dg_style', 'juzhe', 'luding_rafterspan', 'rafter_count', 'roof_height', 'roof_style', 'shoushan', 'tuishan', 'use_hallway', 'x_1', 'x_2', 'x_3', 'x_4', 'x_rooms', 'y_1', 'y_2', 'y_3', 'y_rooms'],
  purlinStepCount: ['rafter_count'],
  resolveDougong: ['dg_extend', 'dg_height', 'dg_style'],
  roofOrigin: ['DK', 'dg_extend', 'dg_height', 'dg_style', 'pillar_height', 'platform_height', 'use_dg', 'use_pingbanfang'],
  getRafterData: ['DK', 'chong', 'dg_extend', 'dg_height', 'dg_style', 'juzhe', 'liangtou', 'luding_rafterspan', 'qiqiao', 'rafter_count', 'roof_height', 'roof_style', 'shoushan', 'template_name', 'tuishan', 'use_hallway', 'x_1', 'x_2', 'x_3', 'x_4', 'x_rooms', 'y_1', 'y_2', 'y_3', 'y_rooms'],
  getTaimingData: ['DK', 'pillar_diameter', 'platform_extend', 'platform_height', 'x_1', 'x_2', 'x_3', 'x_4', 'x_rooms', 'y_1', 'y_2', 'y_3', 'y_rooms'],
  getStepData: ['DK', 'pillar_diameter', 'platform_extend', 'platform_height', 'step_list', 'step_width', 'x_1', 'x_2', 'x_3', 'x_4', 'x_rooms', 'y_1', 'y_2', 'y_3', 'y_rooms'],
  getPillarData: ['DK', 'combo_type', 'dg_extend', 'dg_height', 'dg_withbeam', 'hallway_side', 'is_showPlatform', 'juzhe', 'luding_rafterspan', 'pillar_diameter', 'pillar_height', 'pillar_insert', 'pillar_net', 'rafter_count', 'roof_height', 'roof_style', 'use_dg', 'use_hallway', 'use_pingbanfang', 'x_1', 'x_2', 'x_3', 'x_4', 'x_rooms', 'y_1', 'y_2', 'y_3', 'y_rooms'],
  getDougongLayout: ['DK', 'dg_gap', 'pillar_diameter', 'roof_style', 'use_dg', 'use_hallway', 'use_pingbanfang', 'x_1', 'x_2', 'x_3', 'x_4', 'x_rooms', 'y_1', 'y_2', 'y_3', 'y_rooms'],
  getDgFangData: ['DK', 'dg_extend', 'dg_height', 'dg_scale', 'dg_style', 'roof_style', 'use_dg', 'use_pingbanfang', 'x_1', 'x_2', 'x_3', 'x_4', 'x_rooms', 'y_1', 'y_2', 'y_3', 'y_rooms'],
  getBeamData: ['DK', 'dg_extend', 'dg_gap', 'dg_height', 'dg_style', 'hallway_side', 'juzhe', 'luding_rafterspan', 'pillar_diameter', 'pillar_height', 'pillar_net', 'platform_height', 'rafter_count', 'roof_height', 'roof_style', 'shoushan', 'tuishan', 'use_dg', 'use_hallway', 'use_pingbanfang', 'x_1', 'x_2', 'x_3', 'x_4', 'x_rooms', 'y_1', 'y_2', 'y_3', 'y_rooms'],
  getUpperFrameData: ['DK', 'dg_extend', 'dg_height', 'dg_style', 'dg_withbeam', 'juzhe', 'luding_rafterspan', 'rafter_count', 'roof_height', 'roof_style', 'shoushan', 'tuishan', 'use_dg', 'use_hallway', 'x_1', 'x_2', 'x_3', 'x_4', 'x_rooms', 'y_1', 'y_2', 'y_3', 'y_rooms'],
  getPingzuoData: ['DK', 'dg_extend', 'dk_scale', 'use_balcony_railing', 'x_1', 'x_2', 'x_3', 'x_4', 'x_rooms', 'y_1', 'y_2', 'y_3', 'y_rooms'],
  getEfangData: ['DK', 'dg_extend', 'dg_height', 'dg_withbeam', 'hallway_side', 'juzhe', 'luding_rafterspan', 'pillar_height', 'rafter_count', 'roof_height', 'roof_style', 'use_dg', 'use_hallway', 'use_pingbanfang', 'use_smallfang', 'x_1', 'x_2', 'x_3', 'x_4', 'x_rooms', 'y_1', 'y_2', 'y_3', 'y_rooms'],
  getBawangquanData: ['DK', 'combo_type', 'dg_extend', 'dg_height', 'dg_withbeam', 'hallway_side', 'juzhe', 'luding_rafterspan', 'paint_style', 'pillar_height', 'rafter_count', 'roof_style', 'use_dg', 'use_hallway', 'use_pingbanfang', 'use_smallfang', 'x_1', 'x_2', 'x_3', 'x_4', 'x_rooms', 'y_1', 'y_2', 'y_3', 'y_rooms'],
  getJinfangData: ['DK', 'dg_extend', 'dg_height', 'dg_withbeam', 'hallway_side', 'juzhe', 'luding_rafterspan', 'pillar_height', 'pillar_net', 'rafter_count', 'roof_height', 'roof_style', 'use_dg', 'use_double_eave', 'use_hallway', 'use_pingbanfang', 'x_1', 'x_2', 'x_3', 'x_4', 'x_rooms', 'y_1', 'y_2', 'y_3', 'y_rooms'],
  getQuetiData: ['DK', 'dg_extend', 'dg_height', 'dg_withbeam', 'hallway_side', 'juzhe', 'luding_rafterspan', 'pillar_diameter', 'pillar_height', 'rafter_count', 'roof_height', 'roof_style', 'use_dg', 'use_hallway', 'use_pingbanfang', 'use_smallfang', 'x_1', 'x_2', 'x_3', 'x_4', 'x_rooms', 'y_1', 'y_2', 'y_3', 'y_rooms'],
  getWangbanData: ['DK', 'chong', 'dg_extend', 'dg_height', 'dg_style', 'juzhe', 'liangtou', 'luding_rafterspan', 'qiqiao', 'rafter_count', 'roof_height', 'roof_style', 'shoushan', 'template_name', 'tuishan', 'use_hallway', 'use_pie', 'use_wangban', 'x_1', 'x_2', 'x_3', 'x_4', 'x_rooms', 'y_1', 'y_2', 'y_3', 'y_rooms'],
  getCornerRafterData: ['DK', 'chong', 'dg_extend', 'dg_height', 'dg_style', 'juzhe', 'liangtou', 'luding_rafterspan', 'qiqiao', 'rafter_count', 'roof_height', 'roof_style', 'shoushan', 'template_name', 'tuishan', 'use_hallway', 'use_pie', 'x_1', 'x_2', 'x_3', 'x_4', 'x_rooms', 'y_1', 'y_2', 'y_3', 'y_rooms'],
  getGridData: ['DK', 'chong', 'dg_extend', 'dg_height', 'dg_style', 'is_showTiles', 'juzhe', 'liangtou', 'luding_rafterspan', 'qiqiao', 'rafter_count', 'roof_height', 'roof_qiao_point', 'roof_style', 'shoushan', 'template_name', 'tile_scale', 'tile_width', 'tuishan', 'use_hallway', 'x_1', 'x_2', 'x_3', 'x_4', 'x_rooms', 'y_1', 'y_2', 'y_3', 'y_rooms'],
  getRidgeData: ['DK', 'chong', 'dg_extend', 'dg_height', 'dg_style', 'is_showTiles', 'juzhe', 'liangtou', 'luding_rafterspan', 'paoshou_count', 'qiqiao', 'rafter_count', 'roof_height', 'roof_style', 'shoushan', 'template_name', 'tile_scale', 'tuishan', 'use_hallway', 'x_1', 'x_2', 'x_3', 'x_4', 'x_rooms', 'y_1', 'y_2', 'y_3', 'y_rooms'],
}
