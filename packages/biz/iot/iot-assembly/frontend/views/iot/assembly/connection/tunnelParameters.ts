/**
 * 连接地址里的 SSH 隧道参数（`ssh.*`）。
 *
 * 隧道不是独立协议：它只把 TCP 目标改道到 SSH 服务器另一端，所以界面上它是
 * 「连接地址的附加项」而不是驱动选项。参数由后端 `protocol-ssh-tunnel` 解释，
 * 前端只负责读写同一组键，键名必须与后端 `SshTunnelSettings` 常量保持一致。
 */
import { isSerialConnection } from './connectionParameters.ts'

export const tunnelKeys = {
  host: 'ssh.host',
  port: 'ssh.port',
  user: 'ssh.user',
  password: 'ssh.password',
  privateKey: 'ssh.private-key',
  passphrase: 'ssh.passphrase',
  fingerprint: 'ssh.fingerprint'
} as const

export interface TunnelSettings {
  host: string
  port: string
  user: string
  password: string
  privateKey: string
  passphrase: string
  fingerprint: string
}

const emptyTunnel: TunnelSettings = {
  host: '',
  port: '',
  user: '',
  password: '',
  privateKey: '',
  passphrase: '',
  fingerprint: ''
}

function splitAddress(address: string) {
  const queryStart = address.indexOf('?')
  return {
    base: queryStart < 0 ? address : address.slice(0, queryStart),
    options: new URLSearchParams(queryStart < 0 ? '' : address.slice(queryStart + 1))
  }
}

/** 地址是否声明了 SSH 隧道（以 `ssh.host` 为准，与后端一致）。 */
export function hasTunnel(address: string) {
  return !!splitAddress(address).options.get(tunnelKeys.host)
}

/** 读取隧道参数；未配置的键返回空串，便于直接绑定表单。 */
export function readTunnel(address: string): TunnelSettings {
  const { options } = splitAddress(address)
  return {
    host: options.get(tunnelKeys.host) ?? '',
    port: options.get(tunnelKeys.port) ?? '',
    user: options.get(tunnelKeys.user) ?? '',
    password: options.get(tunnelKeys.password) ?? '',
    privateKey: options.get(tunnelKeys.privateKey) ?? '',
    passphrase: options.get(tunnelKeys.passphrase) ?? '',
    fingerprint: options.get(tunnelKeys.fingerprint) ?? ''
  }
}

/**
 * 写回隧道参数：空值删除键，其余键原位更新，地址目标和其它查询参数保持不变。
 *
 * 传入空 host 即摘除整组隧道参数，回到直连地址。
 */
export function writeTunnel(address: string, settings: Partial<TunnelSettings>) {
  const { base, options } = splitAddress(address)
  const next: TunnelSettings = { ...emptyTunnel, ...settings }
  for (const [field, key] of Object.entries(tunnelKeys) as [keyof TunnelSettings, string][]) {
    const value = String(next[field] ?? '').trim()
    if (value) options.set(key, value)
    else options.delete(key)
  }
  const query = options.toString()
  return query ? `${base}?${query}` : base
}

/**
 * 隧道地址只支持显式写端口的 TCP 目标；串口无法被端口转发。
 *
 * 串口判据走 `isSerialConnection()`（与连接表单同一份）：只认 `:serial://` 会让
 * `modbus-rtu:///dev/ttyUSB0` 与 `modbus-rtu://COM3` 通过校验，用户打开隧道开关后
 * 后端才在 `ssh.*` 上做端口转发 —— 目标却是串口路径，报错会落在字段名之外的层。
 */
export function tunnelTargetError(address: string) {
  const { base } = splitAddress(address)
  if (isSerialConnection(base)) return 'SSH 隧道只能转发 TCP 地址，串口请直连'
  const schemeEnd = base.indexOf('://')
  if (schemeEnd < 0) return '连接地址缺少协议前缀'
  const queryStart = base.indexOf('?', schemeEnd)
  const authority = base.slice(schemeEnd + 3, queryStart < 0 ? undefined : queryStart)
  const hostPort = authority.slice(authority.lastIndexOf('@') + 1)
  const port = hostPort.slice(hostPort.lastIndexOf(':') + 1)
  if (!hostPort.includes(':') || !/^\d+$/.test(port)) return 'SSH 隧道要求地址写出端口，例如 tcp://10.0.0.5:502'
  return ''
}

/** 表单里能直接判断的必填项；凭据二选一由后端最终裁决。 */
export function tunnelFormError(settings: TunnelSettings) {
  if (!String(settings.host ?? '').trim()) return ''
  if (!String(settings.user ?? '').trim()) return '请填写 SSH 用户名'
  if (!String(settings.password ?? '').trim() && !String(settings.privateKey ?? '').trim()) {
    return '请填写 SSH 密码或私钥'
  }
  const port = String(settings.port ?? '').trim()
  if (port && (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)) {
    return 'SSH 端口须为 1 到 65535'
  }
  return ''
}
