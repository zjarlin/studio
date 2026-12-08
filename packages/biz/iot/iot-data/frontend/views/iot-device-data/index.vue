<template>
  <DeviceDataPage :service="service" />
</template>

<script setup lang="ts">
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { IOT_DEVICE_DATA_SERVICE } from '../../../shared/index.ts'
import DeviceDataPage from '../../standalone/DeviceDataPage.vue'
import '../../standalone/page.css'

/**
 * 宿主页面只是「取服务」的薄适配层：
 * - 服务由市场条目 `host/iot-device-data-service` 的 `apply()` 绑定；没装/被卸掉时
 *   `service` 为 undefined，页面显示
 *   「遥测服务未启用」，不会偷偷发请求；
 * - 真正的页面、表格、详情弹窗与独立 npm 形态完全同一份（`frontend/standalone`）。
 */
defineOptions({ name: 'IotDeviceData' })

const service = useService(IOT_DEVICE_DATA_SERVICE, { reactive: true })
</script>
