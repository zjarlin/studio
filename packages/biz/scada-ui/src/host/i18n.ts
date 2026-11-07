// 画布模块的文案统一走宿主的 vue-i18n 全局实例；包内不自带第二套 locale 状态。
import { useI18n as useVueI18n } from 'vue-i18n'

export function useI18n() {
  return useVueI18n({ useScope: 'global' })
}
