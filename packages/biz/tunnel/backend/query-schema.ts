/** Elysia 查询 schema：校验结果就是共享的 {@link normalizeTunnelQuery}。 */
import { z } from 'zod'

import { normalizeTunnelQuery } from '../shared/query.ts'

/**
 * 所有字段都先按未知输入收下，再交给共享归一化函数。
 *
 * 这样既能让 Elysia / Eden 推导出 `TunnelQuery`，又保留了旧行为：非法枚举与
 * 非正分页参数被省略，而不是变成 422。
 */
export const TunnelQuerySchema = z
  .record(z.string(), z.unknown())
  .transform(normalizeTunnelQuery)
