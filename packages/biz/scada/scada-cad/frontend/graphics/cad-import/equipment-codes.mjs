/**
 * 内置设备族 code：CAD 识别表、AI 复核的允许集合与转换器共用一份。
 *
 * 单独成文件是为了让分步表单只引入这张字符串表，不把 DXF 解析器带进首屏 chunk。
 */
export const EQUIPMENT_CODES = [
  'reactor', 'jacketed-reactor', 'heat-exchanger', 'centrifugal-pump', 'vacuum-pump', 'dosing-pump',
  'plate-frame-press', 'fluid-bed-dryer', 'cage-mill', 'sludge-centrifuge', 'belt-filter-press',
  'wet-scrubber', 'fan', 'compressor', 'centrifugal-blower', 'silo', 'horizontal-tank',
  'atmospheric-storage-tank', 'vertical-tank'
]
