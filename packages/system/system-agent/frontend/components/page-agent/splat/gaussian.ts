/**
 * 单图深度反投影 → 3D Gaussian Splatting 点云。
 *
 * 这里不做神经网络训练：Depth Anything V2 只负责给出相对深度，本模块把
 * 像素反投影成各向异性高斯（表面切向大、法向薄），写成标准 3DGS PLY。
 * 因此它是「单图 2.5D 高斯溅射」，适合页面助手里快速预览，
 * 不能替代多视角采集 + COLMAP/gsplat 训练得到的真实三维重建。
 */

export interface DepthGaussianInput {
  /** 与 depth 同尺寸的 RGBA 图像。 */
  rgba: Uint8ClampedArray
  width: number
  height: number
  /** Depth Anything 输出的相对深度/视差，长度 width*height。 */
  depth: Float32Array
  /** 采样步长：1 最密，2/3 更快。 */
  stride?: number
  /** 焦距（像素）；省略时按 58° 水平视场估计。 */
  focal?: number
  /** 深度映射范围（米），只影响观感尺度，不是真实测距。 */
  near?: number
  far?: number
}

export interface GaussianCloud {
  count: number
  positions: Float32Array
  colors: Float32Array
  scales: Float32Array
  rotations: Float32Array
  opacities: Float32Array
  radius: number
}

const SH_C0 = 0.28209479177387814
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const logit = (value: number) => Math.log(value / (1 - value))

function percentile(values: Float32Array, ratio: number): number {
  if (values.length === 0) return 0
  const sorted = Float32Array.from(values).sort()
  const index = clamp(Math.floor(sorted.length * ratio), 0, sorted.length - 1)
  return sorted[index]
}

function quaternionFromNormal(nx: number, ny: number, nz: number): [number, number, number, number] {
  // 从局部 +Z 旋到法向的最短弧四元数（w, x, y, z）。
  const length = Math.hypot(nx, ny, nz) || 1
  const x = nx / length
  const y = ny / length
  const z = nz / length
  if (z < -0.999999) return [0, 0, 1, 0]
  const w = 1 + z
  const qx = -y
  const qy = x
  const qz = 0
  const norm = Math.hypot(w, qx, qy, qz) || 1
  return [w / norm, qx / norm, qy / norm, qz / norm]
}

/**
 * 把深度图变成高斯云。像素越近，高斯越小；深度断裂处自动缩小并降低不透明度，
 * 避免前景边缘拉出一整片「果冻墙」。
 */
export function depthToGaussians(input: DepthGaussianInput): GaussianCloud {
  const { rgba, width, height, depth } = input
  const stride = Math.max(1, Math.floor(input.stride ?? 1))
  const focal = input.focal && input.focal > 1 ? input.focal : 0.82 * Math.max(width, height)
  const near = input.near ?? 0.45
  const far = input.far ?? 7
  const cx = (width - 1) / 2
  const cy = (height - 1) / 2

  const sample = new Float32Array(Math.ceil(depth.length / 13))
  let sampleIndex = 0
  for (let index = 0; index < depth.length; index += 13) {
    const value = depth[index]
    if (Number.isFinite(value)) sample[sampleIndex++] = value
  }
  const low = percentile(sample.subarray(0, sampleIndex), 0.02)
  const high = percentile(sample.subarray(0, sampleIndex), 0.98)
  const span = Math.max(1e-6, high - low)

  const depthAt = (x: number, y: number): number => {
    const px = clamp(x, 0, width - 1) | 0
    const py = clamp(y, 0, height - 1) | 0
    const raw = depth[py * width + px]
    if (!Number.isFinite(raw)) return far
    const normalized = clamp((raw - low) / span, 0, 1)
    return near + (1 - normalized) * (far - near)
  }

  const positions: number[] = []
  const colors: number[] = []
  const scales: number[] = []
  const rotations: number[] = []
  const opacities: number[] = []
  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity

  for (let v = 0; v < height; v += stride) {
    for (let u = 0; u < width; u += stride) {
      const offset = (v * width + u) * 4
      if (rgba[offset + 3] < 8) continue
      const z = depthAt(u, v)
      if (!Number.isFinite(z) || z <= 0) continue
      const px = ((u - cx) * z) / focal
      const py = (-(v - cy) * z) / focal
      const pz = -z

      // 用左右/上下邻点的三维差分估法向；断裂处法向不可靠，退化为朝向相机。
      const left = [-((u - 1 - cx) * depthAt(u - 1, v)) / focal, -((v - cy) * depthAt(u - 1, v)) / focal, -depthAt(u - 1, v)]
      const right = [-((u + 1 - cx) * depthAt(u + 1, v)) / focal, -((v - cy) * depthAt(u + 1, v)) / focal, -depthAt(u + 1, v)]
      const up = [-((u - cx) * depthAt(u, v - 1)) / focal, -((v - 1 - cy) * depthAt(u, v - 1)) / focal, -depthAt(u, v - 1)]
      const down = [-((u - cx) * depthAt(u, v + 1)) / focal, -((v + 1 - cy) * depthAt(u, v + 1)) / focal, -depthAt(u, v + 1)]
      const ax = right[0] - left[0]
      const ay = right[1] - left[1]
      const az = right[2] - left[2]
      const bx = down[0] - up[0]
      const by = down[1] - up[1]
      const bz = down[2] - up[2]
      let nx = ay * bz - az * by
      let ny = az * bx - ax * bz
      let nz = ax * by - ay * bx
      if (nz < 0) { nx = -nx; ny = -ny; nz = -nz }

      const dzx = Math.abs(depthAt(u + stride, v) - depthAt(u - stride, v)) / (far - near)
      const dzy = Math.abs(depthAt(u, v + stride) - depthAt(u, v - stride)) / (far - near)
      const edge = clamp(Math.max(dzx, dzy) / 0.18, 0, 1)
      const footprint = (z / focal) * stride * 1.55
      const sx = Math.max(1e-4, footprint * (1 - edge * 0.35))
      const sy = Math.max(1e-4, footprint * (1 - edge * 0.35))
      const sz = Math.max(1e-5, footprint * 0.22)
      const opacity = clamp(0.92 - edge * 0.5, 0.16, 0.96)

      positions.push(px, py, pz)
      colors.push(
        (rgba[offset] / 255 - 0.5) / SH_C0,
        (rgba[offset + 1] / 255 - 0.5) / SH_C0,
        (rgba[offset + 2] / 255 - 0.5) / SH_C0,
      )
      scales.push(Math.log(sx), Math.log(sy), Math.log(sz))
      rotations.push(...quaternionFromNormal(nx, ny, nz))
      opacities.push(logit(opacity))
      minX = Math.min(minX, px); maxX = Math.max(maxX, px)
      minY = Math.min(minY, py); maxY = Math.max(maxY, py)
      minZ = Math.min(minZ, pz); maxZ = Math.max(maxZ, pz)
    }
  }

  const count = positions.length / 3
  const ox = (minX + maxX) / 2
  const oy = (minY + maxY) / 2
  const oz = (minZ + maxZ) / 2
  const radius = Math.max(maxX - minX, maxY - minY, maxZ - minZ) / 2

  // 以点云中心为原点，查看器的 OrbitControls 直接绕中心转。
  for (let index = 0; index < positions.length; index += 3) {
    positions[index] -= ox
    positions[index + 1] -= oy
    positions[index + 2] -= oz
  }

  return {
    count,
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
    scales: new Float32Array(scales),
    rotations: new Float32Array(rotations),
    opacities: new Float32Array(opacities),
    radius: Number.isFinite(radius) ? radius : 1,
  }
}

const HEADER = `ply
format binary_little_endian 1.0
comment generated by std-aio page-agent depth2splat
element vertex COUNT
property float x
property float y
property float z
property float nx
property float ny
property float nz
property float f_dc_0
property float f_dc_1
property float f_dc_2
property float opacity
property float scale_0
property float scale_1
property float scale_2
property float rot_0
property float rot_1
property float rot_2
property float rot_3
end_header
`

/** 按 3DGS 标准 PLY 写出二进制文件；Spark / SuperSplat / gsplat 均可直接读取。 */
export function encodeGaussianPly(cloud: GaussianCloud): Uint8Array {
  const header = HEADER.replace('COUNT', String(cloud.count))
  const headerBytes = new TextEncoder().encode(header)
  const recordBytes = 17 * 4
  const bytes = new Uint8Array(headerBytes.byteLength + cloud.count * recordBytes)
  bytes.set(headerBytes, 0)
  const view = new DataView(bytes.buffer, headerBytes.byteLength)
  let offset = 0
  const write = (value: number) => {
    view.setFloat32(offset, value, true)
    offset += 4
  }
  for (let index = 0; index < cloud.count; index += 1) {
    write(cloud.positions[index * 3])
    write(cloud.positions[index * 3 + 1])
    write(cloud.positions[index * 3 + 2])
    // 法向不参与 3DGS 渲染，写 0 保持格式完整。
    write(0); write(0); write(0)
    write(cloud.colors[index * 3])
    write(cloud.colors[index * 3 + 1])
    write(cloud.colors[index * 3 + 2])
    write(cloud.opacities[index])
    write(cloud.scales[index * 3])
    write(cloud.scales[index * 3 + 1])
    write(cloud.scales[index * 3 + 2])
    write(cloud.rotations[index * 4])
    write(cloud.rotations[index * 4 + 1])
    write(cloud.rotations[index * 4 + 2])
    write(cloud.rotations[index * 4 + 3])
  }
  return bytes
}
