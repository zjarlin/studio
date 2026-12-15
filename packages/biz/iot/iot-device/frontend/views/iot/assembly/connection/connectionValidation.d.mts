/** 连接草稿的保存前校验。 */

export interface ValidatableConnection {
  name?: string | null
  connectionString?: string | null
  protocolCode?: string | null
}

export const TCP_PROTOCOLS: string[]
/** 纯串口驱动：要设备名，没有主机与端口可填。 */
export const SERIAL_PROTOCOLS: string[]
export function requiresNetworkEndpoint(code?: string | null): boolean
export function invalidConnection<T extends ValidatableConnection>(connections?: T[]): T | undefined
/** 该用哪条文案：串口那条不提 IP / 主机名和端口。 */
export function invalidConnectionMessageKey(connection?: ValidatableConnection | null): string
