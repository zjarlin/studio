import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ARCHITECTURES,
  REFERENCE_CONFIGS,
  SOFTWARE_MATRIX,
  assessConfig,
  listArchitectures,
  recommendConfig,
  referenceSummary,
  supportedSystems,
  validateDeployment
} from './system-environment.mjs'

// 白皮书 §6 系统环境：软件环境（架构/CPU/OS）与硬件参考配置。

test('软件环境覆盖 X86/ARM/LoongArch/MIPS/ALPHA 五种架构', () => {
  assert.deepEqual(ARCHITECTURES.sort(), ['ALPHA', 'ARM', 'LoongArch', 'MIPS', 'X86'])
  const archs = listArchitectures()
  assert.deepEqual(archs.find((item) => item.arch === 'X86').cpus.sort(), ['AMD', 'Intel', '兆芯', '海光'].sort())
})

test('X86 Intel/AMD 支持 Windows 与多种国产/Linux 系统', () => {
  const systems = supportedSystems('X86', 'Intel')
  for (const expected of ['Windows7', 'Windows10', 'Windows Server 2008-2019', '银河麒麟', '中标麒麟', '凝思', '统信', 'Ubuntu', 'CentOS']) {
    assert.ok(systems.includes(expected), `缺少系统 ${expected}`)
  }
})

test('国产架构的操作系统映射正确', () => {
  assert.deepEqual(supportedSystems('LoongArch', '龙芯'), ['银河麒麟'])
  assert.deepEqual(supportedSystems('MIPS', '龙芯'), ['中标麒麟'])
  assert.deepEqual(supportedSystems('ALPHA', '申威'), ['统信'])
  assert.deepEqual(supportedSystems('ARM', '飞腾'), ['银河麒麟', '凝思'])
})

test('未知架构或 CPU 报错/返回不支持', () => {
  assert.throws(() => supportedSystems('NOPE', 'Intel'), /未知架构/)
  assert.throws(() => supportedSystems('ARM', 'Intel'), /不支持 CPU/)
  assert.equal(validateDeployment('ARM', 'Intel', '统信').supported, false)
  assert.equal(validateDeployment('ARM', '飞腾', '统信').supported, false)
  assert.equal(validateDeployment('ARM', '飞腾', '银河麒麟').supported, true)
})

test('硬件参考配置六档且位号上限为 100 万', () => {
  assert.equal(REFERENCE_CONFIGS.length, 6)
  assert.deepEqual(REFERENCE_CONFIGS.map((item) => item.points), [50000, 100000, 200000, 300000, 500000, 1000000])
  assert.equal(referenceSummary().maxPoints, 1000000)
  assert.equal(REFERENCE_CONFIGS[0].bits, '32/64 位')
  assert.equal(REFERENCE_CONFIGS[5].bits, '64 位')
})

test('按位号数量取覆盖的最小档位', () => {
  assert.equal(recommendConfig(30000).points, 50000)
  assert.equal(recommendConfig(50000).points, 50000)
  assert.equal(recommendConfig(60000).points, 100000)
  assert.equal(recommendConfig(150000).points, 200000)
  assert.equal(recommendConfig(1000000).points, 1000000)
})

test('参考配置给出 CPU/内存/硬盘/网卡参数', () => {
  const tier = recommendConfig(150000)
  assert.equal(tier.cpuCores, 4)
  assert.equal(tier.memoryGb, 8)
  assert.equal(tier.diskTb, 1)
  assert.equal(tier.network, '1000M')
  const big = recommendConfig(1000000)
  assert.equal(big.cpuCores, 8)
  assert.equal(big.memoryGb, 32)
  assert.equal(big.diskTb, 8)
})

test('超出参考配置上限时按最大档位给出并提示扩容', () => {
  const result = recommendConfig(3000000)
  assert.equal(result.beyondReference, true)
  assert.equal(result.memoryGb, 32)
  assert.match(result.note, /扩容/)
  assert.throws(() => recommendConfig(-1), /位号数量非法/)
})

test('并发客户端较多时给出提高配置的提示', () => {
  assert.equal(recommendConfig(100000).note, '')
  assert.match(recommendConfig(100000, { concurrentClients: 1200 }).note, /并发客户端较多/)
})

test('assessConfig 逐项比对实际配置是否达标', () => {
  const ok = assessConfig(150000, { cpuCores: 4, memoryGb: 8, diskTb: 1, bits: '64 位' })
  assert.equal(ok.meets, true)
  assert.ok(ok.checks.every((item) => item.meets))
  assert.equal(ok.bits.meets, true)
  // 内存不足
  const weak = assessConfig(300000, { cpuCores: 4, memoryGb: 8, diskTb: 2, bits: '64 位' })
  assert.equal(weak.meets, false)
  assert.equal(weak.checks.find((item) => item.field === 'memoryGb').meets, false)
  // 位数不足：30 万位号要求 64 位
  const bits = assessConfig(300000, { cpuCores: 4, memoryGb: 16, diskTb: 2, bits: '32/64 位' })
  assert.equal(bits.bits.meets, false)
  assert.equal(bits.meets, false)
})

test('5 万位号以下允许 32/64 位', () => {
  const result = assessConfig(40000, { cpuCores: 2, memoryGb: 4, diskTb: 1, bits: '32/64 位' })
  assert.equal(result.bits.required, '32/64 位')
  assert.equal(result.meets, true)
})

test('综合场景：给定部署环境与位号数量给出校验与参考配置', () => {
  // 部署在飞腾 + 银河麒麟的 ARM 平台
  const deployment = validateDeployment('ARM', '飞腾', '银河麒麟')
  assert.equal(deployment.supported, true)
  // 20 万位号的参考配置为 64 位 / 4 核 / 8G / 1T / 1000M
  const reference = recommendConfig(200000)
  assert.equal(reference.bits, '64 位')
  assert.equal(reference.cpuCores, 4)
  // 实际配置达标
  assert.equal(assessConfig(200000, { cpuCores: 4, memoryGb: 8, diskTb: 1, bits: '64 位' }).meets, true)
  // 软件环境矩阵含 5 类架构
  assert.equal(SOFTWARE_MATRIX.length, 5)
})
