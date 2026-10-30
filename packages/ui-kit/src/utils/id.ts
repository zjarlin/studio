/** 生成唯一 DOM id：优先用浏览器原生实现，测试/SSR 环境退化为时间戳 + 随机串。 */
export const generateUUID = (): string =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
