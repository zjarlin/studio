/**
 * 随心记后端能力的出口。页面只依赖 `shared`，不从这个入口 import。
 *
 * 分三层导出：
 *
 * - `service/`：事务边界（`MemoryCore`）与门面（`MemoryService`）；
 * - `store/`：纯函数写入/读取集合，用例可以直接用 sql.js 夹具调；
 * - `cipher.ts` / `service/isolate.ts` / `service/classifier.ts`：纯函数，无连接依赖。
 *
 * `SQL` 与模型行形状也导出：将来接后台 worker（`memory:compile`）时它要拿同一份
 * `CompilationTask` 类型，而不是自己抄一遍。
 */

// 副作用 import：模块求值期注册 `NOTE_VAULT_KEY`（类型补全在同一文件的 declare module）。
import './environment.ts'

export { MemoryCore } from './service/memory-core.ts'
export { MemoryService, type MemoryActor } from './service/memory-service.ts'
export { MemoryFailure, isMemoryFailure, type MemoryFailureKind } from './service/errors.ts'
export { Vault, vaultKeyOf } from './cipher.ts'
export { isolate, type Isolation, type IsolatedSecret } from './service/isolate.ts'
export { classify, type Decision, type ChatIntent } from './service/classifier.ts'
export { memorySql, type MemoryDb, type MemorySession, type MemorySql, type MemoryBindings } from './sql.ts'
export { createCore, type Core, type CoreOptions } from './store/core.ts'
export { TASK_INSTRUCTIONS, claim, submit, fail, resolve, proposal } from './store/queue.ts'
export { SSH_CHANNEL_MISSING, validateSshDraft } from './store/ssh.ts'
export { renderSharedPage, sharePathOf, isShareToken, type SharedPage } from './store/share.ts'
export { MemoryController } from './controller/memory-controller.ts'
