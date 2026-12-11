import { z } from 'zod'
import { registerEnvironment } from '@zjarlin/config-center/shared/config'

/**
 * `@zjarlin/memory-ui` 自己的环境键。
 *
 * 只有本包知道「随心记的加密主密钥叫什么、什么时候必须有」。把它登记进
 * `@zjarlin/config-center` 会让平台包认识业务语义；登记在这里则「装包 = 注册键」：
 * 宿主 / 用例 import 本包后端半边时，`env.get('NOTE_VAULT_KEY')` 自动有补全与类型。
 *
 * 键是 **optional**：未配置时本包在请求期以 503 响亮失败（见 `MemoryCore.vault`），
 * 而不是让整个宿主因为一个没人用的功能拒绝启动。
 */
export const MemoryEnvironmentSchema = z.object({
  /** 加密主密钥；任意长度字符串，服务端按 SHA-256 派生成 32 字节 AES-256 密钥。 */
  NOTE_VAULT_KEY: z.string().optional(),
})

registerEnvironment('@zjarlin/memory-ui', MemoryEnvironmentSchema)

declare module '@zjarlin/config-center/shared/registration' {
  interface EnvironmentRegistry {
    readonly '@zjarlin/memory-ui': typeof MemoryEnvironmentSchema
  }
}
