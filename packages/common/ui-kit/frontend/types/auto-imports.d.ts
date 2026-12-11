export {}

declare global {
  const computed: (typeof import('vue'))['computed']
  const nextTick: (typeof import('vue'))['nextTick']
  const onMounted: (typeof import('vue'))['onMounted']
  const onUnmounted: (typeof import('vue'))['onUnmounted']
  const reactive: (typeof import('vue'))['reactive']
  const readonly: (typeof import('vue'))['readonly']
  const ref: (typeof import('vue'))['ref']
  const shallowRef: (typeof import('vue'))['shallowRef']
  const unref: (typeof import('vue'))['unref']
  const watch: (typeof import('vue'))['watch']
  const watchEffect: (typeof import('vue'))['watchEffect']
  const useAttrs: (typeof import('vue'))['useAttrs']
  const useSlots: (typeof import('vue'))['useSlots']
  const useRoute: (typeof import('vue-router'))['useRoute']
  const useRouter: (typeof import('vue-router'))['useRouter']
  // 两条来源不同：消息门面在 @zjarlin/ui-ports，词条门面在独立包 `@zjarlin/i18n`。
  // 必须与 `ui/vite.config.ts` 的 AutoImport 配置逐条一致，否则
  // 「tsc 认为有全局 useI18n、构建期却没有注入」会表现成运行期 undefined。
  const useMessage: (typeof import('@zjarlin/ui-ports/host'))['useMessage']
  const useI18n: (typeof import('@zjarlin/i18n/host'))['useI18n']
}
