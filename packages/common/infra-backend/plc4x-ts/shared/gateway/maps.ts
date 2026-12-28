import type { EventPhase, FireEventType } from './signal.ts'

export interface EventMapping {
  readonly event: FireEventType
  readonly phase: EventPhase
  readonly alarm: boolean
}

const A_INFO: Readonly<Record<number, EventMapping>> = {
  0x01: { event: 'FIRE', phase: 'OCCUR', alarm: true },
  0x02: { event: 'SUPERVISE', phase: 'OCCUR', alarm: false },
  0x03: { event: 'START', phase: 'OCCUR', alarm: false },
  0x04: { event: 'FEEDBACK', phase: 'OCCUR', alarm: false },
  0x05: { event: 'SHIELD', phase: 'OCCUR', alarm: false },
  0x06: { event: 'UNSHIELD', phase: 'OCCUR', alarm: false },
  0x07: { event: 'FAULT', phase: 'OCCUR', alarm: true },
  0x08: { event: 'FAULT', phase: 'RECOVER', alarm: false },
  0x09: { event: 'START', phase: 'OCCUR', alarm: false },
  0x0a: { event: 'STOP', phase: 'OCCUR', alarm: false },
  0x0b: { event: 'WARN', phase: 'OCCUR', alarm: false },
  0x0c: { event: 'WARN', phase: 'RECOVER', alarm: false },
  0x0d: { event: 'FIRE', phase: 'OCCUR', alarm: true },
  0x0e: { event: 'FIRE', phase: 'RECOVER', alarm: false },
  0x0f: { event: 'STOP', phase: 'OCCUR', alarm: false },
  0x10: { event: 'OFFLINE', phase: 'OCCUR', alarm: true },
  0x11: { event: 'OFFLINE', phase: 'RECOVER', alarm: false },
  0x12: { event: 'TEST', phase: 'OCCUR', alarm: false },
  0x13: { event: 'TEST', phase: 'RECOVER', alarm: false },
  0x14: { event: 'DIRTY', phase: 'OCCUR', alarm: false },
  0x15: { event: 'FEEDBACK', phase: 'RECOVER', alarm: false },
  0x16: { event: 'SELF_CHECK', phase: 'OCCUR', alarm: false },
  0x17: { event: 'SUPERVISE', phase: 'RECOVER', alarm: false },
  0x20: { event: 'HOST_STATUS', phase: 'STATUS', alarm: false },
  // 21H 是用户信息传输装置（网关）状态，不等同于消防主机状态。
  0x21: { event: 'EVENT', phase: 'STATUS', alarm: false },
}

/** 海湾主机状态字（信息类型 0x20）。值为 0 表示故障/禁止，1 表示正常/允许。 */
const A_HOST_ATTR: Readonly<Record<number, readonly [string, number, EventMapping?]>> = {
  0x01: ['reset', 1],
  0x02: ['main_power', 0, { event: 'SYSTEM_FAULT', phase: 'OCCUR', alarm: true }],
  0x03: ['main_power', 1, { event: 'SYSTEM_FAULT', phase: 'RECOVER', alarm: false }],
  0x04: ['backup_power', 0, { event: 'SYSTEM_FAULT', phase: 'OCCUR', alarm: true }],
  0x05: ['backup_power', 1, { event: 'SYSTEM_FAULT', phase: 'RECOVER', alarm: false }],
  0x06: ['manual_allow', 1],
  0x07: ['auto_allow', 1],
  // 以下按《HX100AB 传输网关与服务器通讯规约》表 3（信息类型 20H 主机状态字）补齐。
  0x08: ['spray', 1],
  0x09: ['power_on', 1],
  0x0a: ['power_on', 0],
  0x0b: ['self_check', 1],
  0x0c: ['all_off', 1],
  0x0d: ['direct_allow', 0],
  0x0e: ['direct_allow', 1],
  0x0f: ['manual_allow', 0],
  0x10: ['auto_allow', 0],
  0x11: ['spray', 0],
  0x12: ['bus_fault', 1],
  0x13: ['delay', 1],
  0x14: ['delay', 1],
  0x15: ['delay', 0],
  0x16: ['self_check', 0],
  0x17: ['all_on', 1],
  0x18: ['mute', 1],
  0x19: ['all_auto', 1],
  0x1a: ['all_confirm', 1],
  0x1b: ['on_duty', 1],
  0x1c: ['on_duty', 0],
  0x1d: ['test', 1],
  0x20: ['all_auto', 0],
  0x21: ['simulate_link', 1],
  0x22: ['monitor_status', 1],
  0x23: ['debug_status', 1],
  0x24: ['user_login', 1],
  0x25: ['fire', 1, { event: 'FIRE', phase: 'OCCUR', alarm: true }],
  0x26: ['comm_fault', 1],
  0x27: ['comm_fault', 0],
  0x28: ['link_fault', 1],
  0x29: ['link_fault', 0],
  0x2a: ['conn_fault', 1],
  0x2b: ['conn_fault', 0],
}

/** A 厂家海湾内部类型 → GB 4717-2024 表 C.16。未列出的码保留原值。 */
const A_TYPE: Readonly<Record<number, number>> = {
  1: 22,
  2: 31,
  3: 23,
  11: 61,
  13: 86,
  15: 62,
  16: 180,
  17: 184,
  18: 183,
  19: 202,
  20: 203,
  21: 194,
  76: 82,
}

export function mapHxInfo(infoType: number, status: number): {
  mapping: EventMapping
  attributes?: Readonly<Record<string, number>>
} {
  if (infoType === 0x20) {
    const host = A_HOST_ATTR[status]
    if (host) {
      const mapping = host[2] ?? { event: 'HOST_STATUS' as const, phase: 'STATUS' as const, alarm: false }
      const attributes: Record<string, number> = { [host[0]]: host[1] }
      // 慧消表 3 只有“总线故障(12H)”没有对应恢复码，主机复位(01H)时清除。
      if (status === 0x01) attributes.bus_fault = 0
      return { mapping, attributes }
    }
  }
  return { mapping: A_INFO[infoType] ?? { event: 'EVENT', phase: 'STATUS', alarm: false } }
}

export function mapHxType(vendorCode: number): number {
  return A_TYPE[vendorCode] ?? vendorCode
}

export function mapCtrlType(vendorCode: number): number {
  if (vendorCode >= 240 && vendorCode <= 255) return vendorCode + 256
  return vendorCode
}

export function mapCtrlEvent(code: number): EventMapping {
  if (code === 2 || code === 3 || code === 4 || (code >= 5 && code <= 7) || code === 14 || code === 15) {
    return { event: 'FIRE', phase: 'OCCUR', alarm: true }
  }
  if (code === 8) return { event: 'WARN', phase: 'OCCUR', alarm: false }
  if (code === 20 || code === 21 || code === 22 || code === 23 || code === 700) {
    return { event: 'START', phase: 'OCCUR', alarm: false }
  }
  if (code === 26 || code === 27 || code === 702) return { event: 'FEEDBACK', phase: 'OCCUR', alarm: false }
  if (code === 28 || code === 703) return { event: 'FEEDBACK', phase: 'RECOVER', alarm: false }
  if (code === 29 || code === 30 || code === 701) return { event: 'STOP', phase: 'OCCUR', alarm: false }
  if (code === 70) return { event: 'SUPERVISE', phase: 'OCCUR', alarm: false }
  if (code === 71) return { event: 'SUPERVISE', phase: 'RECOVER', alarm: false }
  if (code === 72) return { event: 'SHIELD', phase: 'OCCUR', alarm: false }
  if (code === 73) return { event: 'UNSHIELD', phase: 'OCCUR', alarm: false }
  if (code === 122 || code === 127 || code === 128 || code === 129 || code === 120 || code === 121) {
    return { event: 'HOST_STATUS', phase: 'STATUS', alarm: false }
  }
  if (code === 123 || code === 381) return { event: 'SELF_CHECK', phase: 'OCCUR', alarm: false }
  // 控制器故障统一归入系统故障，不再单独作为一种故障类型。
  if (code === 133) return { event: 'SYSTEM_FAULT', phase: 'OCCUR', alarm: true }
  if (code === 134) return { event: 'SYSTEM_FAULT', phase: 'RECOVER', alarm: false }
  // 九盛 80~88：80/86 为设备/部件类故障，其余为主机电、充电、通信、回路、线路、接地等系统故障。
  if (code === 80 || code === 86) return { event: 'FAULT', phase: 'OCCUR', alarm: true }
  if (code === 100 || code === 106) return { event: 'FAULT', phase: 'RECOVER', alarm: false }
  if (code === 81 || code === 82 || code === 83 || code === 84 || code === 85 || code === 87 || code === 88) {
    return { event: 'SYSTEM_FAULT', phase: 'OCCUR', alarm: true }
  }
  if (code === 101 || code === 102 || code === 103 || code === 104 || code === 105 || code === 107 || code === 108) {
    return { event: 'SYSTEM_FAULT', phase: 'RECOVER', alarm: false }
  }
  if ((code >= 80 && code <= 90) || (code >= 347 && code <= 356) || (code >= 404 && code <= 413)
    || (code >= 456 && code <= 459) || (code >= 500 && code <= 572)) {
    return { event: 'FAULT', phase: 'OCCUR', alarm: true }
  }
  if ((code >= 100 && code <= 110) || (code >= 367 && code <= 376) || (code >= 424 && code <= 433)
    || (code >= 476 && code <= 479) || (code >= 600 && code <= 672)) {
    return { event: 'FAULT', phase: 'RECOVER', alarm: false }
  }
  return { event: 'EVENT', phase: 'STATUS', alarm: false }
}

export function ctrlHostAttributes(code: number): Readonly<Record<string, number>> | undefined {
  switch (code) {
    // 九盛控制器故障分类（事件码 80~88 故障，100~108 恢复），与慧消主机状态字统一到同一组属性。
    case 80: return { general_fault: 1 }
    case 81: return { comm_fault: 1 }
    case 82: return { main_power: 0 }
    case 83: return { backup_power: 0 }
    case 84: return { charge_fault: 1 }
    case 85: return { loop_fault: 1 }
    case 86: return { component_fault: 1 }
    case 87: return { line_fault: 1 }
    case 88: return { ground_fault: 1 }
    case 100: return { general_fault: 0 }
    case 101: return { comm_fault: 0 }
    case 102: return { main_power: 1 }
    case 103: return { backup_power: 1 }
    case 104: return { charge_fault: 0 }
    case 105: return { loop_fault: 0 }
    case 106: return { component_fault: 0 }
    case 107: return { line_fault: 0 }
    case 108: return { ground_fault: 0 }
    case 120: return { power_on: 1 }
    case 121: return { power_on: 0 }
    case 122: return { reset: 1 }
    case 123: return { self_check: 1 }
    case 124: return { self_check: 0 }
    case 127: return { manual_allow: 1, auto_allow: 0 }
    case 128: return { auto_allow: 1, manual_allow: 0 }
    case 129: return { mute: 1 }
    case 3: return { fire: 1 }
    default: return undefined
  }
}
