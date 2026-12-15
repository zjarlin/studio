import type { CadBounds, CadLayer, CadUnits } from './index.mjs'

export interface CadSvgResult {
    svg: string
    width: number
    height: number
    layers: CadLayer[]
    units: CadUnits
    warnings: string[]
}

export function renderCadSvg(
    text: string,
    options?: {
        layers?: string[]
        width?: number
        height?: number
        stroke?: string
        textFill?: string
        /** 模型空间裁剪框；传单张图幅的 bounds 可避免整图缩成细线。 */
        viewport?: CadBounds
    }
): CadSvgResult
