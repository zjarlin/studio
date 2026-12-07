# 设备遥测数据

已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。模型：`iotDeviceData`。

- 宿主形态：`index.vue` 只从容器取 `IOT_DEVICE_DATA_SERVICE`，页面实现与独立 npm 形态共用
  `frontend/standalone/DeviceDataPage.vue`。
- 独立形态：`@zjarlin/iot-data-ui/standalone`，一行 `createIotData(...).render('#app')`
  加一行 `runtime.register(router)`；数据来自 `DeviceCollectionSpi`。
- 页面没有 `v-meta`：它不进菜单目录，按 component `iot-device-data/index` 直连。
