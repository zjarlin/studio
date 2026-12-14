/** 产品、设备与装配的 Controller 由同一个 `./controllers` 出口登记。 */

import './environment.ts'

export {
  AssetRoutes,
  DeviceCategoryController,
  DeviceController,
  ProductCategoryController,
  ProductController,
} from './controller/asset-controller.ts'

import {
  DeviceCategoryController,
  DeviceController,
  ProductCategoryController,
  ProductController,
} from './controller/asset-controller.ts'

export { ComponentController } from './controller/component-controller.ts'
export { ComputedPointController } from './controller/computed-point-controller.ts'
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
export { AssemblyOverviewController } from './controller/assembly-overview-controller.ts'
export {
  DriverBindingController,
  IngestionApiController,
  IngestionRoutes,
  ThingBindingController,
} from './controller/ingestion-controller.ts'
export {
  PushIngestionController,
  PushIngestionRoutes,
} from './controller/push-ingestion-controller.ts'
export { IotStatsController } from './controller/stats-controller.ts'
export { IotHomeStatsController } from './controller/home-stats-controller.ts'

import { ComponentController } from './controller/component-controller.ts'
import { ComputedPointController } from './controller/computed-point-controller.ts'
import { OpcUaCertificateController } from './controller/opcua-certificate-controller.ts'
import {
  AssemblyDeviceController,
  AssemblyProductController,
} from './controller/assembly-controller.ts'
import { AssemblyOverviewController } from './controller/assembly-overview-controller.ts'
import {
  DriverBindingController,
  IngestionApiController,
  ThingBindingController,
} from './controller/ingestion-controller.ts'
import {
  PushIngestionController,
} from './controller/push-ingestion-controller.ts'
import { IotStatsController } from './controller/stats-controller.ts'
import { IotHomeStatsController } from './controller/home-stats-controller.ts'

/** 运行时装载和契约检查共用这份清单。 */
export const CONTROLLERS = [
  ProductController,
  DeviceController,
  ProductCategoryController,
  DeviceCategoryController,
  ComponentController,
  ComputedPointController,
  AssemblyDeviceController,
  AssemblyProductController,
  AssemblyOverviewController,
  DriverBindingController,
  ThingBindingController,
  IngestionApiController,
  PushIngestionController,
  OpcUaCertificateController,
  IotStatsController,
  IotHomeStatsController,
]
