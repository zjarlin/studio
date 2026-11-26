import 'reflect-metadata'
import type { Context } from '@deepseek-ai/cordis'

import { InversifyBridgeBase } from '../backend/bridge.ts'

/**
 * UI 宿主的 DI 插件。
 *
 * 与 `InversifyBackend` 是同一个 `InversifyBridgeBase` 的两个具名子类：
 * 容器、装饰器注册表、解析器都只有一份，拆开的只是入口 ——
 * `ui/` 与功能包的前端半边 import `/frontend`，后端功能包 import `/backend`，
 * 谁依赖谁由包的出口判定，不靠口头约定。
 *
 * 这里刻意零额外逻辑：UI 侧需要的 Vue 集成在 `frontend/vue.ts` /
 * `frontend/vue-app.ts`，不属于容器桥接本身。
 */
export class InversifyUi extends InversifyBridgeBase {
  static override provide = 'di'
}

export const name = 'zjarlin/cordis-ext/frontend'
export const provide = InversifyUi.provide

/** Cordis 插件入口（UI 半边）。 */
export function apply(ctx: Context): void {
  ctx.plugin(InversifyUi)
}

export default { name, provide, apply }
