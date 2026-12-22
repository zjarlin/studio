import { depthToGaussians, encodeGaussianPly, type GaussianCloud } from './gaussian.ts'
import { estimateDepth, type DepthStatus } from './depth.ts'
import { estimateMatte } from './matte.ts'

export type SplatQuality = 'fast' | 'balanced' | 'high'

export interface GeneratedSplat {
  name: string
  bytes: ArrayBuffer
  blob: Blob
  count: number
  radius: number
  width: number
  height: number
}

const STRIDE: Record<SplatQuality, number> = {
  fast: 3,
  balanced: 2,
  high: 1,
}

/** 单图生成 3DGS PLY：Depth Anything V2 给出深度，再由 gaussian.ts 写出标准 PLY。 */
export async function generateSplatFromImage(
  source: File | string,
  quality: SplatQuality = 'balanced',
  status?: DepthStatus,
): Promise<GeneratedSplat> {
  const depth = await estimateDepth(source, status)
  status?.('提取主体（抠图）…')
  const alpha = await estimateMatte(depth.rgba, depth.width, depth.height, status)
  for (let index = 0; index < alpha.length; index += 1) {
    const offset = index * 4 + 3
    depth.rgba[offset] = Math.round(depth.rgba[offset] * alpha[index])
  }
  status?.('生成主体高斯点云…')
  const cloud: GaussianCloud = depthToGaussians({
    rgba: depth.rgba,
    width: depth.width,
    height: depth.height,
    depth: depth.depth,
    stride: STRIDE[quality] ?? 2,
  })
  if (cloud.count === 0) throw new Error('没有生成有效高斯点，请换一张有明确景深的图片')
  status?.('写出 3DGS PLY…')
  const encoded = encodeGaussianPly(cloud)
  const bytes = encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength) as ArrayBuffer
  const name = `${(depth.sourceName || 'image').replace(/\.[^.]+$/, '') || 'image'}-${quality}.ply`
  return {
    name,
    bytes,
    blob: new Blob([bytes], { type: 'application/octet-stream' }),
    count: cloud.count,
    radius: cloud.radius,
    width: depth.width,
    height: depth.height,
  }
}
