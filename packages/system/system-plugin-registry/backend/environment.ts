import { z } from 'zod'
import { EnvironmentBooleanSchema, registerEnvironment } from '@zjarlin/config-center/shared/config'

const schema = z.object({
  PLUGIN_MARKET_INDEX_URL: z.union([z.literal(''), z.url({ protocol: /^https$/ })]).optional(),
  PLUGIN_MARKET_INTERVAL_MS: z.coerce.number().int().min(10000).max(2147483647).optional(),
  PLUGIN_MARKET_SAFE_MODE: EnvironmentBooleanSchema.optional(),
})

registerEnvironment('@zjarlin/system-plugin-registry', schema, { startupOnly: Object.keys(schema.shape) })

declare module '@zjarlin/config-center/shared/registration' {
  interface EnvironmentRegistry {
    readonly '@zjarlin/system-plugin-registry': typeof schema
  }
}
