import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import type { RequestClient } from '@zjarlin/http'
import { IOT_DEVICE_DATA_SERVICE } from '../shared/index.ts'
import { HttpIotDeviceDataService } from '../shared/api.ts'

/**
 * 「设备遥测数据」在插件市场里的条目，同时是它前端服务的**唯一**安装点。
 *
 * ## 为什么绑定写在这里，而不是 `shared/api.ts` 的 `@Single`
 *
 * `@Single` 是启动期全局清单：`InversifyUi` 建容器时无条件把它绑进去，与市场状态无关。
 * 结果就是「卸载」只让卡片变回「安装」—— 容器里那份实现还在，页面照旧能开。
 * 热插拔要先把这个洞补上：装 = 在**本次安装的 Fiber** 上绑定，卸 = 随 Fiber 解绑
 * （`ctx.di` 会被 Cordis 的 tracker 指到调用方 Fiber）。
 *
 * `defaultEnabled: true` + 不带 `builtIn`：构建期就装上（用户不该先点一次「安装」），
 * 但市场里可以关掉 —— 这就是用户要的「界面勾选」。
 *
 * ## 为什么**不**写 `pages`
 *
 * `pages` 是「这个条目拥有哪一页」的判据，值必须与页面 `v-meta` 采集出的 `component`
 * 逐字相同。本包的页面刻意没有 `v-meta`（`pages.ts` 的注释写了原因：补了会凭空多出
 * 一条侧栏菜单），因此它不进菜单目录、也不进路由表 —— 写进去没有任何一行会被隐藏，
 * 只会让下一个读代码的人以为这里有一条菜单归属关系。
 *
 * 代价要说清楚：卸载只解绑服务。页面本来就只能按 component `iot-device-data/index`
 * 直连（见 README §5），卸掉后直连仍会打开页面，只是显示「遥测服务未启用」。
 */
export default createPluginMarketRegistration({
  id: 'host/iot-device-data-service',
  name: '物联网遥测服务',
  description: '设备遥测数据查询页的读服务（`/iot/device-data/{page,get,list-by-condition}`）。',
  category: 'integration',
  publisher: '物联网遥测',
  defaultEnabled: true,
  plugin: {
    name: 'host/iot-device-data-service',
    // `di` 是 Inversify 容器的服务名；`host:request` 让宿主请求端口就绪后才 apply。
    inject: ['di', 'host:request'],
    apply(ctx) {
      const request = ctx.get('host:request')?.value as RequestClient | undefined
      if (request === undefined) {
        throw new Error('host/iot-device-data-service: host:request 未绑定，无法创建 HTTP 实现')
      }
      ctx.di.bindInstance(IOT_DEVICE_DATA_SERVICE, new HttpIotDeviceDataService(request))
    }
  }
})
