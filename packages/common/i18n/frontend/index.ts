// 前端半边的公开入口。
//
// 只有一条规则：页面与功能包从这里拿「翻译」和「端口契约」，
// 不从 `./vue.ts` 或 `./di.ts` 伸手（那两个是宿主适配与自注册入口）。
export { HOST_I18N, type HostI18nPort, type LocaleMessages } from '../shared/index.ts'
export {
  configureMessages,
  copyMessages,
  mergeMessages,
  messages,
  t
} from './messages/index.ts'
export { createStaticI18nPort, createVueI18n, type VueI18nOptions, type VueI18nPort } from './vue.ts'
export { getLocale, useI18n, createTranslator } from './host.ts'
