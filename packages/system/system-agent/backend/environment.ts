import { z } from 'zod'
import { registerEnvironment } from '@zjarlin/config-center/shared/config'

/**
 * `@zjarlin/system-agent-ui` 自己的环境键（Pi Agent 模型配置）。
 *
 * 三项都是 optional：Pi 只在真正打开会话时读取，缺配置时以验证错误提示用户到
 * 「设置中心 → 配置中心 → 智能体 / Pi」补齐，而不是让整个宿主拒绝启动。
 * 运行期由 `PiAgentRuntime` 每次 `open()` 通过 `ConfigCenterService` 动态读取，
 * 保存后立即生效，不要求写进 `.env`。
 */
export const SystemAgentEnvironmentSchema = z.object({
  /** Pi 使用的 OpenAI 兼容服务地址（可带或不带 /v1）。 */
  PI_BASE_URL: z.string().optional().describe('Pi 模型服务地址（OpenAI 兼容）'),
  /** Pi 的模型 API Key；敏感键，配置中心不回显旧值，留空编辑表示保留旧值。 */
  PI_API_KEY: z.string().optional().describe('Pi 模型 API Key（保密）'),
  /** Pi 默认模型标识；请求与智能体定义都没有指定模型时使用。 */
  PI_MODEL: z.string().optional().describe('Pi 默认模型标识'),
})

registerEnvironment('@zjarlin/system-agent-ui', SystemAgentEnvironmentSchema)

declare module '@zjarlin/config-center/shared/registration' {
  interface EnvironmentRegistry {
    readonly '@zjarlin/system-agent-ui': typeof SystemAgentEnvironmentSchema
  }
}
