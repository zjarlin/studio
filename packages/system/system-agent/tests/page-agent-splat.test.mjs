import { test } from 'node:test'
import assert from 'node:assert/strict'
import { splatFormatOf, isSplatAttachment } from '../frontend/components/page-agent/splat/formats.ts'
import { depthToGaussians, encodeGaussianPly } from '../frontend/components/page-agent/splat/gaussian.ts'
import { createSplatControl } from '../frontend/components/page-agent/splat/splat-control.ts'
import { summarizePly } from '../frontend/components/page-agent/attachments.ts'

test('splat 扩展名识别只接受页面助手支持的四种 3DGS 格式', () => {
  assert.equal(splatFormatOf('scan.ply'), 'ply')
  assert.equal(splatFormatOf('SCAN.SPLAT'), 'splat')
  assert.equal(splatFormatOf('a.ksplat'), 'ksplat')
  assert.equal(splatFormatOf('a.spz'), 'spz')
  assert.equal(splatFormatOf('room.glb'), undefined)
  assert.equal(isSplatAttachment({ name: 'scan.ply' }), true)
  assert.equal(isSplatAttachment({ name: 'photo.png' }), false)
})

test('深度图写出标准 3DGS PLY，颜色、缩放和四元数都是有限值', () => {
  const width = 4
  const height = 4
  const rgba = new Uint8ClampedArray(width * height * 4)
  const depth = new Float32Array(width * height)
  for (let index = 0; index < width * height; index += 1) {
    rgba[index * 4] = 40 + index * 8
    rgba[index * 4 + 1] = 120
    rgba[index * 4 + 2] = 220 - index * 5
    rgba[index * 4 + 3] = 255
    depth[index] = 0.2 + index * 0.05
  }
  const cloud = depthToGaussians({ rgba, width, height, depth, stride: 1 })
  assert.equal(cloud.count, 16)
  assert.equal(cloud.positions.length, 48)
  assert.ok(cloud.radius > 0)
  for (const value of [...cloud.positions, ...cloud.scales, ...cloud.opacities]) {
    assert.equal(Number.isFinite(value), true)
  }
  for (let index = 0; index < cloud.count; index += 1) {
    const q = cloud.rotations.subarray(index * 4, index * 4 + 4)
    assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-5)
  }
  const ply = encodeGaussianPly(cloud)
  const header = new TextDecoder().decode(ply.subarray(0, 1200))
  assert.match(header, /^ply\nformat binary_little_endian 1\.0/)
  assert.match(header, /element vertex 16/)
  assert.match(header, /property float f_dc_0/)
  assert.match(header, /property float rot_3/)
  const headerBytes = header.indexOf('end_header\n') + 'end_header\n'.length
  assert.equal(ply.byteLength, headerBytes + 16 * 17 * 4)
})

test('PLY 摘要能识别 3DGS 并读出高斯点数量', async () => {
  const header = `ply
format binary_little_endian 1.0
element vertex 12345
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
  const summary = JSON.parse(await summarizePly(new File([header], 'scan.ply')))
  assert.equal(summary.type, 'gaussian-splat')
  assert.equal(summary.gaussians, 12345)
  assert.equal(summary.headerComplete, true)
})

test('页面助手自带 view 和 generate 两个高斯溅射工具，缺附件时给出模型可见错误', async () => {
  const control = createSplatControl({ attachments: () => [] })
  const tools = control.agentTools()
  assert.deepEqual(tools.map((tool) => tool.name), ['view_gaussian_splat', 'generate_gaussian_splat_from_image'])
  await assert.rejects(() => tools[0].execute({}), /没有找到高斯溅射附件/)
  await assert.rejects(() => tools[1].execute({}), /没有找到图片附件/)

  const opened = await tools[0].execute({ url: 'https://example.test/scan.ply', title: '示例' })
  assert.equal(opened.ok, true)
  assert.equal(control.state.open, true)
  assert.equal(control.state.title, '示例')
  assert.equal(control.state.source.url, 'https://example.test/scan.ply')
  control.close()
  assert.equal(control.state.open, false)
})
