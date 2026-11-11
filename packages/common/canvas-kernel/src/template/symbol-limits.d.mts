/**
 * 图元源码的体积上限（UTF-16 码元数）。模板 / HTML / 标准 SVG 与单个路径部件共用。
 * 三处必须同步：本模块、catalog 校验、JVM 的 ScadaAssetValidation。
 */
export const SYMBOL_SOURCE_MAX_LENGTH: number
export const SYMBOL_PATH_MAX_LENGTH: number
/** 报错文案里的人类可读体量，例如 `1048576 个字符（1 MiB）`。 */
export function symbolLimitLabel(limit: number): string
