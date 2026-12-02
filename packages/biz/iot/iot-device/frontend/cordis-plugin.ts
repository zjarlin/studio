import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http'
import { IOT_DEVICE_SERVICE_TOKEN } from '../shared/index.ts'
import { HttpIotDeviceService } from '../shared/http-service.ts'

/**
 * 「产品与设备」在市场里的条目，同时是它服务的**唯一**安装点。
 *
 * 之前这个文件只做市场登记（`apply()` 空着），服务另由 `shared/api.ts` 的 `@Single`
 * 在启动时无条件进容器。后果是「装没装这个包」在界面上看不出来：卸载只让卡片变回
 * 可安装，容器里那份实现还在，页面照旧能开。热插拔要先把这个洞补上。
 *
 * 所以绑定写在 `apply(ctx)` 里：`ctx.di` 会把 `this.ctx` 指到**调用方 Fiber**（Cordis
 * 的 service tracker 机制），因此 `bindInstance` 的回收跟着这次安装走，卸载即解绑。
 * 这也是不能再用 `@Single` 的原因 —— 它是启动期全局清单，与 Fiber 无关。
 *
 * 数据层由**装配方**决定，这里只绑「宿主 HTTP」这一种：
 *   * 宿主实现从容器取 `HOST_REQUEST_CLIENT`，打 `/admin-api/iot/*`；
 *   * npm 消费方用 `@zjarlin/iot-device-ui/standalone` 的 `createIotDeviceWorkspace()`，
 *     自带一个本地数据实现（消费方给存储适配器，不给就连内存），完全不碰 HTTP。
 * 两条路共用同一份 `IotDeviceService` 契约与同一个 Vue 页面，页面不需要知道自己跑在哪。
 */
export default createPluginMarketRegistration({
  id: 'iot/device-workspace',
  name: '物联网产品与设备',
  description: '产品与设备（左产品树 / 右设备列表、分类维护、详情工作台）的页面与服务装配。',
  category: 'business',
  publisher: '物联网产品与设备',
  // 构建期就装上（用户不该先点一次「安装」），但市场里可以关掉 —— 这就是热插拔。
  // 不带 `builtIn`：那个字段的意思是「开机接线，卸掉就白屏」，业务功能不是接线。
  defaultEnabled: true,
  // 这一条**拥有**哪一页。少了它，卸载只会解绑服务、卡片变回「安装」，
  // 而侧栏的「物联网 → 产品与设备」还在、点进去因为取不到 `IOT_DEVICE_SERVICE_TOKEN` 白屏。
  // 值就是页面 `v-meta` 采集出来的 `component`（`iot/assets/index.vue` 的锚点），
  // 两边逐字相同 —— 它是「这个条目管哪些页面」的唯一判据，不要另起一份映射表。
  pages: ['iot/assets/index'],
  plugin: {
    name: 'iot/device-workspace',
    // `di` 是 InversifyBackend 的服务名；`host:request` 让宿主请求端口就绪后才 apply。
    inject: ['di', 'host:request'],
    apply(ctx) {
      const request = ctx.get('host:request')!.value as RequestClient
      ctx.di.bindInstance(IOT_DEVICE_SERVICE_TOKEN, new HttpIotDeviceService(request))
    }
  }
})
