import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import '../shared/api.ts'

export default createPluginMarketRegistration({
  id: 'host/iot-device-data-service',
  name: '物联网遥测服务',
  description: '加载设备遥测数据服务的 @Single 实现。',
  category: 'integration',
  publisher: '物联网遥测',
  builtIn: true,
  plugin: {
    name: 'host/iot-device-data-service',
    inject: ['di'],
    apply() {},
  },
})
