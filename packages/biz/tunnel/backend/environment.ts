import { z } from 'zod'
import {
  EnvironmentPositiveIntegerSchema,
  registerEnvironment,
} from '@zjarlin/config-center/shared/config'

/**
 * `@zjarlin/tunnel-ui` 自己的环境键。
 *
 * URL / 令牌是**可选集成**：没有引擎的部署（桌面单机、CI、别人的副本）两者都缺是
 * 正常的「未接入」状态。超时则是所有接入部署都要给的普通运行期值，所以必填正整数
 * —— 代码不再回退到 `8000`。
 */
export const TunnelEnvironmentSchema = z.object({
  TUNNEL_AGENT_URL: z.string().optional(),
  TUNNEL_AGENT_TOKEN: z.string().optional(),
  /** 探测超时（毫秒）；agent 要查库，2s 会误判成不可达。缺键 / 非法值当场抛错。 */
  TUNNEL_AGENT_TIMEOUT_MS: EnvironmentPositiveIntegerSchema,
})

registerEnvironment('@zjarlin/tunnel-ui', TunnelEnvironmentSchema)

declare module '@zjarlin/config-center/shared/registration' {
  interface EnvironmentRegistry {
    readonly '@zjarlin/tunnel-ui': typeof TunnelEnvironmentSchema
  }
}
