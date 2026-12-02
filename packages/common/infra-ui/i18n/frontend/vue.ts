// Vue 宿主侧的 i18n 装配。
//
// 为什么在包里而不是宿主 `src/cordis-plugins/vue.ts`：创建 vue-i18n 实例、把端口发布到
// 容器、把实例装成 Vue 插件，这三件事只跟「i18n」有关，与 Vue 应用实例本身无关。
// 留在宿主意味着每换一个宿主（管理后台、单页预览、Electron 壳）都要抄一遍同样的 30 行，
// 而且抄错一处症状极其隐蔽：漏 `flatJson` 让词条变回键名，漏 `cordisValue` 让功能包的
// `registerMessages` 在 apply 阶段抛「不是函数」。
//
// 本文件只依赖 `vue-i18n` 与 `vue`：不 import `@zjarlin/plugin-market`。
// 装配到 Vue 应用的那一步放在 `./di.ts`，靠 Cordis 的 `inject: ['vue-app']` 等应用就绪 ——
// 直接依赖插件市场的 `createVuePlugin()` 会让 `i18n → plugin-market → ui-kit → i18n` 成环，
// 而那条环没有任何实际收益。
import { createI18n } from 'vue-i18n'
import { HOST_I18N, type HostI18nPort, type LocaleMessages } from '../shared/index.ts'
import { copyMessages, mergeMessages, t as builtinTranslate } from './messages/index.ts'

export interface VueI18nOptions {
  /**
   * 语言，默认 `zh-CN`。
   *
   * 只认**已装配词条**的语言：本包内置 `zh-CN`，其它语言必须由调用方通过
   * `messages` 传入整份词表，否则界面会整片显示键名。这不是崩溃（`fallbackLocale`
   * 会回落到 `zh-CN`），而是「看起来没生效」—— 最难查的那种。
   */
  locale?: string
  /** 额外词条（扁平键），按语言分组。宿主自己的语言包从这里进。 */
  messages?: Record<string, LocaleMessages>
  /**
   * 缺省就是模块级 `t()`（内置三张表 → 键名本身）。
   *
   * **不要再**在这里单独叠 `./messages/page.ts`：那张表已经并进 `./messages` 的
   * `defaults`。两条路径各查一张表时的症状是「同一个弹窗里按钮是 `common.ok`、
   * 正文是中文」—— `@ui-kit/host` 的 `message.confirm()` 走模块级 `t()`，
   * 页面走 `useI18n()`，谁缺表只看调用方 import 了哪一个。
   *
   * 宿主需要整张换成自己的表时才覆写这一项。
   */
  translate?: (key: string) => string
}

/**
 * 创建 vue-i18n 实例与端口，**但不**绑定容器、**也不**装进 Vue 应用。
 *
 * 分开是为了让独立预览、截图夹具与单测能只取实例/端口，不必先有一个 Vue app。
 * 宿主装配走 `./di.ts` 的 `I18nCompiletimePlugin`，不要在宿主里再调一次本函数 ——
 * 那会出现两个端口、两份词表。
 */
function buildVueI18n(options: VueI18nOptions = {}) {
  const locale = options.locale ?? 'zh-CN'
  const translate = options.translate ?? builtinTranslate
  const i18n = createI18n({
    legacy: false,
    globalInjection: true,
    locale,
    fallbackLocale: 'zh-CN',
    // 内置壳词条 + 调用方词条。`copyMessages()` 是必需的：`flatJson` 会就地改写入参。
    messages: { 'zh-CN': copyMessages(), ...options.messages },
    flatJson: true,
    // 缺词条时端口会回落到键名本身，这里不必再让 vue-i18n 打警告。
    missingWarn: false,
    fallbackWarn: false
  })
  // `satisfies` 而不是注解：端口类型要保留 `value` 的具体实例类型（`I18n<…>` 泛型参数
  // 一旦被 `ReturnType<typeof createI18n>` 抹平就与实例对不上，报 TS2322）。
  const port = {
    value: i18n,
    // 同步扁平查表。不走 `i18n.global.t`：后者会对未装配的语言插值、复数化并告警，
    // 而这里的契约是「查不到就返回键名」。
    translate: (key: string) => translate(key),
    locale: () => String(i18n.global.locale.value ?? locale),
    registerMessages(messages: LocaleMessages): void {
      // 两处都要写：`mergeMessages` 让模块级 `t()` 立刻可见，
      // `mergeLocaleMessage` 让已挂载组件里的 `useI18n()` 触发响应式更新。
      mergeMessages(messages)
      i18n.global.mergeLocaleMessage(String(i18n.global.locale.value ?? locale), messages)
    }
  } satisfies HostI18nPort & { readonly value: typeof i18n }
  return { i18n, port }
}

/** vue-i18n 实例的**具体**类型；从构建函数推导，避免与 `createI18n` 的泛型参数脱节。 */
export type VueI18nInstance = ReturnType<typeof buildVueI18n>['i18n']

/** 端口上的 `value`：vue-i18n 实例。宿主按 `ctx.get('host:i18n')!.value` 取它。 */
export type VueI18nPort = HostI18nPort & { readonly value: VueI18nInstance }

/**
 * 创建 vue-i18n 实例与端口，**但不**绑定容器、**也不**装进 Vue 应用。
 *
 * 分开是为了让独立预览、截图夹具与单测能只取实例/端口，不必先有一个 Vue app。
 * 宿主装配走 `./di.ts` 的 `I18nCompiletimePlugin`，不要在宿主里再调一次本函数 ——
 * 那会出现两个端口、两份词表。
 */
export const createVueI18n = buildVueI18n

/**
 * 没有 Vue 应用时的端口实现（截图夹具、单页预览、验收脚本、`node --test`）。
 *
 * 这些宿主只在唯一容器里绑一个端口，不创建 vue-i18n：词条表就是模块里那份扁平表，
 * `registerMessages()` 直接并进去。用它与真实宿主共用同一段默认查表顺序，
 * 免得夹具里的兜底文案与线上不一致（历史上就出现过夹具写 `(key) => key`，
 * 截图里露出 `pageHost.selectIcon` 这种未翻译键）。
 */
export function createStaticI18nPort(options: Pick<VueI18nOptions, 'translate' | 'locale'> = {}): HostI18nPort {
  const translate = options.translate ?? builtinTranslate
  return {
    translate: (key: string) => translate(key),
    locale: () => options.locale ?? 'zh-CN',
    registerMessages: (messages: LocaleMessages) => mergeMessages(messages)
  }
}

/** 容器绑定键的唯一出处：宿主与夹具都从这里拿，不各自抄一遍字符串。 */
export { HOST_I18N }
export type { HostI18nPort, LocaleMessages }
