// i18n 包的自注册入口。
//
// 宿主的依赖发现器（`virtual:cordis-plugins`）只读 `package.json` 的 `./di` 导出并显式
// import 这个文件；类上的 `@Single(CompiletimePlugin)` 因此进 Inversify 元数据，
// 组合根一次 `getAll(CompiletimePlugin)` 就把它装进启动序列。
// 宿主 `ui/src/cordis-plugins/` 里不再有 i18n 插件，也没有「先建 vue-i18n 再 bindInstance」
// 的手工接线 —— 那是这个包自己的事。
import type { Context } from '@deepseek-ai/cordis'
import { ConfigurationCenterCompiletimePlugin } from '@studio/common/infra/config-center/frontend/di.ts'
import {
    CompiletimePlugin,
    Single,
    type CompiletimePluginManifest
} from '@zjarlin/cordis-ext/frontend'
import { HOST_I18N } from '../shared/index.ts'
import { configureMessages } from './messages/index.ts'
import { createVueI18n } from './vue.ts'

/** `vue-app` 是本模块唯一需要的宿主服务；形状按最小可用面声明，不引 plugin-market 类型。 */
const VUE_APP = 'vue-app'

/**
 * 装配 i18n：重置壳词条 → 建 vue-i18n 实例 → 发布 `HOST_I18N` → 等 Vue 应用就绪后装插件。
 *
 * 分两段的原因是依赖方向不同：
 *   - 建实例与发布端口只需要**配置中心**（语言来自 `appConfig.locale`），
 *     放在 `before-app` 让功能包在 `after-app` 装载时 `host:i18n` 已经可读；
 *   - 装进 Vue 应用需要 `vue-app`，那由宿主的 Vue 插件在 `after-app` 提供。
 *
 * 第二段不做成 `dependsOn: [RouterCompiletimePlugin]`：那个类在宿主 `ui/src` 里，
 * 包内引用它是一条上行边（包 → 宿主），会同时破坏「可单独复用」和包级门禁。
 * 改用 Cordis 原生的 `inject: ['vue-app']` —— 就绪即启动，与装配顺序无关。
 */
@Single(CompiletimePlugin)
export class I18nCompiletimePlugin extends CompiletimePlugin {
    readonly manifest: CompiletimePluginManifest = {
        name: '国际化',
        description: '装配 vue-i18n、发布 host:i18n 端口并提供全局与局部组件词条解析。'
    }

    override readonly phase = 'before-app' as const
    override readonly dependsOn = [ConfigurationCenterCompiletimePlugin]

    override apply(root: Context): void {
        // 语言来自运行期配置；缺失时 `createVueI18n` 回落到 zh-CN。
        const locale = String(root.get('host:configuration')!.value.appConfig.locale ?? 'zh-CN')
        // 重置壳词条：热重载会把业务包上一轮 `registerMessages()` 的键留下来，
        // 不清掉就能看到「已经卸载的功能还在给文案」。
        configureMessages()

        const { i18n, port } = createVueI18n({ locale })
        // `cordisValue` 必须原样返回端口：默认投影是 `{ value }`，而功能包写
        // `ctx.get('host:i18n').registerMessages(...)`，投影错了会在 apply 阶段抛「不是函数」。
        root.di.bindInstance(HOST_I18N, port, { cordisValue: (value) => value })

        // 第二段：不 `await`。`vue-app` 此刻大概率还没提供，Cordis 会在提供时唤醒这个 fiber；
        // `await` 一个等待依赖的 fiber 也不会真正等，写 `await` 只会让人误以为这里是同步的。
        root.plugin({
            name: 'host/i18n-vue-install',
            inject: [VUE_APP],
            apply(ctx: Context): void {
                // `get(name: string)` 重载返回 any：这里刻意不引 plugin-market 的模块增强，
                // 否则 `i18n → plugin-market → ui-kit → i18n` 成环（类型边也算边）。
                const app = ctx.get(VUE_APP) as { use(plugin: unknown): void } | undefined
                app?.use(i18n)
            }
        })
    }
}
