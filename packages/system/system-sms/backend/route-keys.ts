/**
 * 短信四个路由基址常量（与 Kotlin 各 Controller 的 `routeKey` 逐字一致）。
 *
 * 单独一个文件是因为 `route.ts`（工厂）与 `controller/sms-controllers.ts`
 * (`@Controller` 类) 都要用它们：两者互相 import 会成环，常量抽出来就断了。
 * `route.ts` 仍 `export` 这些名字（re-export），调用点不变。
 */

export const SMS_CHANNEL_ROUTE_KEY = '/system/sms-channel'
export const SMS_TEMPLATE_ROUTE_KEY = '/system/sms-template'
export const SMS_LOG_ROUTE_KEY = '/system/sms-log'
export const SMS_CALLBACK_ROUTE_KEY = '/system/sms/callback'
