/**
 * 本包贡献的 Controller 清单（`@Single(ApiController)` 的登记入口）。
 *
 * 宿主对这个子路径做**副作用 import**，见 `backend-ts/scripts/bundle-controllers.ts`：
 * 「装一个包 = 全部 Controller 自动挂上」的右半边就是这一行。
 *
 * 七个类对应七条前缀：组件库（`/iot/component`）、装配工作台（`/iot/device`、
 * `/iot/product`）、协议接入（`/iot/driver-binding`、`/iot/thing-binding`、
 * `/iot/ingestion`）、OPC UA 证书上传（`/iot/opcua/certificates`）。路由体只有
 * 四份（`ComponentController` 与 `OpcUaCertificateController` 各自带一份，其余由
 * `AssemblyRoutes` / `IngestionRoutes` 建好后由薄壳认领）。
 *
 * `/iot/driver` **不在**这里：驱动目录与能力清单是驱动域的数据，端点随数据一起
 * 搬到 `@zjarlin/iot-driver-ui/controllers`。两边同时注册会触发 `routeAppsOf()`
 * 的端点冲突检测（同路径两个属主，启动即抛）。
 */
export { ComponentController } from './controller/component-controller.ts'
export {
  CERTIFICATE_KINDS,
  MAX_CERTIFICATE_BYTES,
  OpcUaCertificateController,
} from './controller/opcua-certificate-controller.ts'
export {
  AssemblyDeviceController,
  AssemblyProductController,
  AssemblyRoutes,
} from './controller/assembly-controller.ts'
export {
  DriverBindingController,
  IngestionApiController,
  IngestionRoutes,
  ThingBindingController,
} from './controller/ingestion-controller.ts'

import { ComponentController } from './controller/component-controller.ts'
import { OpcUaCertificateController } from './controller/opcua-certificate-controller.ts'
import {
  AssemblyDeviceController,
  AssemblyProductController,
} from './controller/assembly-controller.ts'
import {
  DriverBindingController,
  IngestionApiController,
  ThingBindingController,
} from './controller/ingestion-controller.ts'

/**
 * 本包贡献的 Controller 的**运行时数组**。
 *
 * 导出它而不是只写副作用 import，是为了让宿主的用例能真的把所有类都求值一遍
 * （`typeof X === 'function'`）。顺序不影响装载（`getAll` 的顺序由模块求值顺序
 * 决定，`routeAppsOf` 也不依赖它）。
 */
export const CONTROLLERS = [
  ComponentController,
  AssemblyDeviceController,
  AssemblyProductController,
  DriverBindingController,
  ThingBindingController,
  IngestionApiController,
  OpcUaCertificateController,
]
