// 配置中心的**宿主输入**（`CONFIGURATION_CENTER_INPUT`）的浏览器实现。
//
// 它回答三个问题，三个答案全在本包内：
//   1. 构建期身份与地址 —— `readBuildConfiguration(import.meta.env)`；
//   2. 浏览器平台适配（响应式、主题投影、localStorage）—— `browserSettingsPlatform`；
//   3. 读运行期配置时的「网络那一跳」—— 容器里的 `HOST_NETWORK_FETCH`。
//
// 以前它写在宿主 `ui/src/cordis-plugins/host-configuration.ts`，但三件事的提供方
// （`config-center` 是 ui-kit 的 peer、`browserSettingsPlatform` 在本包 `config/application.ts`、
// https 端口在 `shared/http.ts`）全在 ui-kit 这一侧，宿主那 30 行只是把它们拼起来。
// 判据不是「是不是虚拟模块」，而是「这个包能不能独立成立」—— 能。
import {
    CONFIGURATION_CENTER_INPUT,
    type ConfigurationCenterInput
} from '@studio/common/infra/config-center/shared/index.ts'
import { readBuildConfiguration, type RuntimeBootstrapConfiguration } from '@zjarlin/config-center'
import { Single } from '@zjarlin/cordis-ext/frontend'
import { resolveService } from '@zjarlin/cordis-ext/resolver'
import { HOST_NETWORK_FETCH, type RequestFetcher } from '../shared/http.ts'
import { browserSettingsPlatform } from './config/application.ts'

/**
 * `public/runtime-config.js` 写入的公开启动默认值。
 *
 * 它是**部署期**产物（同域名下可替换、不需要重新构建），所以只能在运行期读
 * `globalThis`，不能在 `vite.config.ts` 里 `define` 进来。
 *
 * 读 `globalThis` 而不是 `window`：本文件随 `@zjarlin/ui-kit/di` 一起被求值，而那个
 * 入口也会在**没有 DOM** 的场合被加载（单测、SSR、别的构建器）。写 `window.__APP_CONFIG__`
 * 会在模块求值那一行抛 `ReferenceError: window is not defined` —— 整个 DI 入口连带失败，
 * 症状是「基础端口全没绑」。`globalThis` 两边都在，取不到就是 `undefined`。
 */
const bootstrap = (globalThis as { __APP_CONFIG__?: RuntimeBootstrapConfiguration })
    .__APP_CONFIG__

@Single(CONFIGURATION_CENTER_INPUT)
export class HostConfigurationInput implements ConfigurationCenterInput {
    readonly build = readBuildConfiguration(import.meta.env, bootstrap)
    readonly platform = browserSettingsPlatform

    /**
     * 读运行期配置（`GET <apiBase>/system/app-config`）用的「网络那一跳」。
     *
     * 写成 getter 而不是构造期字段：`@Single` 的实例由容器在 `provide` 阶段就造出来，
     * 而 `HOST_NETWORK_FETCH` 也可能在同一个阶段稍后才绑定（绑定顺序由各插件决定）。
     * 构造期取一次会固化成 `undefined`，然后**静默**回落到浏览器 `fetch` ——
     * 症状是「宿主替换的那一跳没生效：标题/logo/登录页配置不按预期下发」，
     * 而页面看起来完全正常。
     *
     * 真正读取发生在 `before-app`（配置中心装载时），那时 `provide` 已全部跑完。
     * 没有绑定时返回 `undefined`，策略层回落到 `globalThis.fetch`。
     */
    get fetcher(): RequestFetcher | undefined {
        return resolveService<RequestFetcher>(HOST_NETWORK_FETCH)
    }
}
