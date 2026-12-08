/**
 * RFC 6901 JSON Pointer 的共用解析。
 *
 * MQTT 点位地址与事件字段选择器都使用同一套转义规则。把 token 解析集中在这里，
 * 避免「点位支持 `/detail/pressure`、事件只认顶层字段」这种同一主题地址两套语义。
 */
export function jsonPointerTokensOf(pointer: string): readonly string[] {
  if (!pointer.startsWith('/')) {
    throw new Error(`JSON Pointer 必须以 / 开头：${pointer}`)
  }
  const rawTokens = pointer.split('/').slice(1)
  if (rawTokens.some((token) => /~(?![01])/.test(token))) {
    throw new Error(`JSON Pointer 转义无效，~ 只能写作 ~0 或 ~1：${pointer}`)
  }
  return rawTokens.map(decodeToken)
}

function decodeToken(token: string): string {
  return token.replace(/~1/g, '/').replace(/~0/g, '~')
}
