/** 九盛“控制器监控”私有码表：事件码、主机属性、类型码。 */

import type { EventMapping } from '../common/signal.ts'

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
    // 事件码 80~88 故障，100~108 恢复；与慧消主机状态字归到同一组属性名。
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
