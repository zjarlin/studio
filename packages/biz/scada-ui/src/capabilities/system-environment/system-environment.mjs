// 系统环境（白皮书 §6）：软件环境（架构 / CPU / 支持的操作系统）与硬件参考配置（按位号数量
// 给出建议的 CPU、内存、硬盘与网卡）。内核负责运行环境矩阵查询与部署校验、按位号数量给出
// 参考配置并比对实际配置；纯计算，不接触 DOM 与后端。

/** 支持的架构。 */
export const ARCHITECTURES = ['X86', 'ARM', 'LoongArch', 'MIPS', 'ALPHA']

/**
 * 软件环境矩阵：架构 → 各 CPU → 支持的操作系统。
 * 白皮书原表为合并单元格排版，此处按可读内容逐条建模，便于查询与校验。
 */
export const SOFTWARE_MATRIX = [
  {
    arch: 'X86',
    cpus: [
      {
        cpu: ['Intel', 'AMD'],
        systems: ['Windows7', 'Windows10', 'Windows Server 2008-2019', '银河麒麟', '中标麒麟', '凝思', '统信', 'Ubuntu', 'CentOS']
      },
      {
        cpu: ['兆芯', '海光'],
        systems: ['银河麒麟', '中标麒麟', '凝思', '统信', 'Ubuntu', 'CentOS']
      }
    ]
  },
  {
    arch: 'ARM',
    cpus: [
      { cpu: ['飞腾'], systems: ['银河麒麟', '凝思'] },
      { cpu: ['鲲鹏'], systems: ['Ubuntu'] },
      { cpu: ['树莓派'], systems: ['统信'] }
    ]
  },
  { arch: 'LoongArch', cpus: [{ cpu: ['龙芯'], systems: ['银河麒麟'] }] },
  { arch: 'MIPS', cpus: [{ cpu: ['龙芯'], systems: ['中标麒麟'] }] },
  { arch: 'ALPHA', cpus: [{ cpu: ['申威'], systems: ['统信'] }] }
]

/** 硬件参考配置：按位号数量分档给出建议（白皮书 §6.2）。 */
export const REFERENCE_CONFIGS = [
  { points: 50000, bits: '32/64 位', cpuCores: 2, cpuGhz: 2.4, memoryGb: 4, diskTb: 1, network: '1000/100M' },
  { points: 100000, bits: '32/64 位', cpuCores: 4, cpuGhz: 2.4, memoryGb: 8, diskTb: 1, network: '1000/100M' },
  { points: 200000, bits: '64 位', cpuCores: 4, cpuGhz: 2.4, memoryGb: 8, diskTb: 1, network: '1000M' },
  { points: 300000, bits: '64 位', cpuCores: 4, cpuGhz: 2.4, memoryGb: 16, diskTb: 2, network: '1000M' },
  { points: 500000, bits: '64 位', cpuCores: 6, cpuGhz: 2.4, memoryGb: 16, diskTb: 4, network: '1000M' },
  { points: 1000000, bits: '64 位', cpuCores: 8, cpuGhz: 2.4, memoryGb: 32, diskTb: 8, network: '1000M' }
]

const ARCH_SET = new Set(ARCHITECTURES)
const POINT_MAX = REFERENCE_CONFIGS[REFERENCE_CONFIGS.length - 1].points

/** 列出架构与 CPU。 */
export function listArchitectures() {
  return SOFTWARE_MATRIX.map((entry) => ({ arch: entry.arch, cpus: entry.cpus.flatMap((item) => item.cpu) }))
}

/** 某架构下某 CPU 支持的操作系统。 */
export function supportedSystems(arch, cpu) {
  const entry = requireArch(arch)
  const target = entry.cpus.find((item) => item.cpu.includes(cpu))
  if (!target) throw new Error(`架构 ${entry.arch} 不支持 CPU：${cpu}`)
  return [...target.systems]
}

/**
 * 部署校验：给定 架构 / CPU / 操作系统，判定是否受支持。
 * @returns { supported, arch, cpu, system, systems }
 */
export function validateDeployment(arch, cpu, system) {
  const entry = requireArch(arch)
  const target = entry.cpus.find((item) => item.cpu.includes(cpu))
  if (!target) {
    return { supported: false, arch: entry.arch, cpu, system, systems: [] }
  }
  return { supported: target.systems.includes(system), arch: entry.arch, cpu, system, systems: [...target.systems] }
}

/**
 * 按位号数量给出硬件参考配置：取覆盖该位号数量的最小档位。
 * @param options.concurrentClients 并发客户端数，较多时按白皮书注记提升一档建议
 */
export function recommendConfig(points, options = {}) {
  const count = Number(points)
  if (!Number.isFinite(count) || count < 0) throw new Error(`位号数量非法：${points}`)
  const tier = REFERENCE_CONFIGS.find((item) => count <= item.points)
  if (!tier) {
    // 超出最大档位：按最大档位给出，并提示按比例扩容。
    const max = REFERENCE_CONFIGS[REFERENCE_CONFIGS.length - 1]
    return { ...max, pointsRequested: count, beyondReference: true, note: '超出参考配置上限，需按比例扩容' }
  }
  const clients = Number(options.concurrentClients ?? 0)
  const note = clients > 0 && clients >= 1000 ? '并发客户端较多，请在参考配置基础上适当提高' : ''
  return { ...tier, pointsRequested: count, beyondReference: false, note }
}

/**
 * 比对实际配置与参考配置：逐项给出是否达标。
 * @param actual { cpuCores, memoryGb, diskTb, bits? }
 */
export function assessConfig(points, actual) {
  const reference = recommendConfig(points)
  const checks = [
    { field: 'cpuCores', actual: Number(actual?.cpuCores ?? 0), required: reference.cpuCores },
    { field: 'memoryGb', actual: Number(actual?.memoryGb ?? 0), required: reference.memoryGb },
    { field: 'diskTb', actual: Number(actual?.diskTb ?? 0), required: reference.diskTb }
  ].map((item) => ({ ...item, meets: item.actual >= item.required }))
  // 位数要求：200000 以上要求 64 位。
  const bitsRequired = reference.bits
  const bitsMeets = bitsRequired === '64 位' ? actual?.bits === '64 位' : actual?.bits === '32/64 位' || actual?.bits === '64 位'
  return {
    reference,
    checks,
    bits: { actual: actual?.bits ?? null, required: bitsRequired, meets: bitsMeets },
    meets: checks.every((item) => item.meets) && bitsMeets
  }
}

/** 参考配置总档位与覆盖的位号上限。 */
export function referenceSummary() {
  return { tiers: REFERENCE_CONFIGS.length, maxPoints: POINT_MAX, architectures: ARCHITECTURES.length }
}

function requireArch(arch) {
  const value = String(arch ?? '').trim()
  if (!ARCH_SET.has(value)) throw new Error(`未知架构：${arch}`)
  return SOFTWARE_MATRIX.find((entry) => entry.arch === value)
}
