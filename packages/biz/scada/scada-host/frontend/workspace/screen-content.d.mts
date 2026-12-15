import type { DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import type { IndustrialScene } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'

export const ASSET_LIMIT_BYTES: number
export const INDUSTRIAL_HINT_BYTES: number

export type DrawingContentKind = 'empty' | '2d' | '3d' | 'mixed'
export function drawingContentKind(drawing: DrawingScene, industrial?: IndustrialScene): DrawingContentKind

export interface ScreenContentWithDrawing {
    [key: string]: unknown
    type?: string
    name?: string
    profile?: Record<string, unknown>
    scadaDrawing?: DrawingScene
    industrialScene?: IndustrialScene
    industrialMapping?: IndustrialMapping
}

export function byteSize(value: unknown): number

/** 图元标识 → 设备族。只存与默认值不同的项。 */
export type IndustrialMapping = Record<string, string>

export function applyOptionalField<T extends Record<string, unknown>>(
    content: T,
    field: string,
    value: unknown
): T

export function applyIndustrialScene<
    T extends { industrialScene?: IndustrialScene }
>(content: T, industrialScene?: IndustrialScene | null): T

export function withDrawingContent(
    content: Record<string, unknown> | undefined,
    document: DrawingScene,
    options?: {
        name?: string
        industrialScene?: IndustrialScene | null
        industrialMapping?: IndustrialMapping | null
    }
): ScreenContentWithDrawing

/** 删除画面时从布局里摘掉对它的 `start` / `views` / `navigation.items` 引用。 */
export function withoutScreenLayout(
    layout: Record<string, unknown> | undefined,
    code: string
): Record<string, unknown>

export function mappingOverride(
    mapping: IndustrialMapping | undefined,
    defaults: Record<string, string | undefined> | undefined
): IndustrialMapping | null

export interface ContentMeasurement {
    total: number
    scene: number
    overLimit: boolean
    overHint: boolean
}

export function measureContent(content: { industrialScene?: unknown } | undefined): ContentMeasurement
