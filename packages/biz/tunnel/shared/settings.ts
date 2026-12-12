/**
 * 隧道门户的设置声明。
 *
 * 一张表同时供三处使用：
 * - 设置中心的「隧道门户」页签按它渲染每个键的含义与是否必填；
 * - `backend/environment.ts` 的 Zod schema 必须与这里的键集合一致；
 * - 页面 / 菜单元数据用 {@link TUNNEL_READ_PERMISSION} 做权限裁剪。
 *
 * 值本身不在这里：`TUNNEL_AGENT_TOKEN` 只允许留在服务端，浏览器永远拿不到。
 * 所以这张表描述「有哪些配置项」，实际值由后端 `Env` 读取，页面只显示
 * 引擎快照里非机密的部分。
 */

/** 读隧道登记表的权限码；后端 `TunnelService.authorize()` 与页面 `v-meta` 共用。 */
export const TUNNEL_READ_PERMISSION = 'infra:tunnel:read'

export type TunnelSettingKind = 'url' | 'secret' | 'positive-integer'

export interface TunnelSettingField {
  /** 环境键名，与 `TunnelEnvironmentSchema` 逐字一致。 */
  readonly key: string
  readonly title: string
  readonly kind: TunnelSettingKind
  readonly required: boolean
  readonly description: string
}

/**
 * 设置页签渲染的字段清单。
 *
 * 顺序即展示顺序：先 URL，再令牌，最后超时。`required` 只描述
 * `TunnelEnvironmentSchema`：URL / 令牌是可选集成，超时必须给正整数。
 */
export const TUNNEL_SETTING_FIELDS: readonly TunnelSettingField[] = [
  {
    key: 'TUNNEL_AGENT_URL',
    title: '隧道引擎地址',
    kind: 'url',
    required: false,
    description: '宿主机 agent 的基址，例如 http://172.18.0.1:8121。缺省表示未接入引擎。'
  },
  {
    key: 'TUNNEL_AGENT_TOKEN',
    title: '隧道引擎令牌',
    kind: 'secret',
    required: false,
    description: '与宿主机 AIO_TUNNEL_AGENT_TOKEN 一致；只在服务端读取，不会下发浏览器。'
  },
  {
    key: 'TUNNEL_AGENT_TIMEOUT_MS',
    title: '请求超时（毫秒）',
    kind: 'positive-integer',
    required: true,
    description: '单次请求 agent 的超时；必须是正整数，缺键或非法值会让启动/读取当场报错。'
  }
] as const
