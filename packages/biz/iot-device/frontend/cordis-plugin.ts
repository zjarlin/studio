import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import '../backend/di.ts'

export default createPluginMarketRegistration({
  id: 'host/iot-device-service',
  name: '物联网产品设备服务',
  description: '加载产品、设备服务的 @Single 实现。',
  category: 'business',
  publisher: '物联网产品与设备',
  builtIn: true,
  plugin: {
    name: 'host/iot-device-service',
    inject: ['di'],
    apply() {},
  },
})
