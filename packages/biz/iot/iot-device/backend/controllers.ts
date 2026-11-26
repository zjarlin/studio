/**
 * 本包贡献的 Controller 清单（`@Single(ApiController)` 的登记入口）。
 *
 * 宿主对这个子路径做**副作用 import**，见 `backend-ts/scripts/bundle-controllers.ts`。
 *
 * 四个类对应四条前缀（`/iot/product`、`/iot/device`、`/iot/product-category`、
 * `/iot/device-category`）。路由体只有一份（`AssetRoutes`），四个薄壳各自认领
 * 其中一个 `routeKey` —— `ApiController.routeKey` 是单个字符串。
 */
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

/**
 * 本包贡献的 Controller 的**运行时数组**（顺序不影响装载，见
 * `routeAppsOf` 的说明）。
 */
export const CONTROLLERS = [
  ProductController,
  DeviceController,
  ProductCategoryController,
  DeviceCategoryController,
]
