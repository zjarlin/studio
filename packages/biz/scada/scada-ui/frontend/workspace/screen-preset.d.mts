/** 新建画面的初始图纸预设；实现在 screen-preset.mjs。 */
import type { DrawingScene } from '@scada-kernel/graphics/scene.mjs'

export interface ScreenPreset {
    readonly id: string
    readonly width: number
    readonly height: number
    /** 词条键（词条表在 scada-host）；本模块不引 i18n，保持零依赖。 */
    readonly label: string
}

export declare const SCREEN_PRESETS: readonly ScreenPreset[]

/** 是否是一个已知预设 id。 */
export declare function isScreenPreset(value: unknown): boolean

/** 按预设产出初始图纸；未知 id 回落空白画面。 */
export declare function buildScreenScene(presetId: unknown): DrawingScene

/** 预设的画布尺寸；未知 id 回落空白画面的尺寸。 */
export declare function screenPresetSize(presetId: unknown): { width: number; height: number }
