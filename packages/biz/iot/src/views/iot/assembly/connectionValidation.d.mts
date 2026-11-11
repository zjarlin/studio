/** 连接草稿的保存前校验。 */

export interface ValidatableConnection {
  name?: string | null
  connectionString?: string | null
  protocolCode?: string | null
}

export const TCP_PROTOCOLS: string[]
export function invalidConnection<T extends ValidatableConnection>(connections?: T[]): T | undefined
