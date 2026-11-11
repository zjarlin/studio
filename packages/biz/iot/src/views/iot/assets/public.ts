// 「产品与设备」功能切片的公开入口（SPI）。
//
// 功能切片之间只能从这里互相依赖：包外/其他切片看到的是这份清单，
// 不是 `category/CategoryManager.vue`、`api/device.ts` 这类内部实现路径。
// 这样重排内部文件不会波及调用方，也让门禁能区分「公开契约」与「私有实现」。
export { default as IotAssets } from './index.vue'
export { default as CategoryManager } from './category/CategoryManager.vue'
export { default as ProductDetail } from './product/ProductDetail.vue'
export { default as DeviceDetail } from './device/DeviceDetail.vue'
export * as ProductApi from './api/product'
export * as ProductCategoryApi from './api/product-category'
export * as DeviceApi from './api/device'
export * as DeviceCategoryApi from './api/device-category'
