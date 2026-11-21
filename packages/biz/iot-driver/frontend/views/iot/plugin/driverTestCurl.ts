import { requireService } from '@zjarlin/cordis-ext/frontend/vue'
import { IotDriverService, type IotDriverTestCurlVO, type IotDriverVO } from '../../../../shared/index.ts'
import { appConfig, getAccessToken } from '@ui-kit/host'

const apiBaseUrl = () => {
  const parsed = new URL(appConfig.apiBase, window.location.origin)
  return parsed.origin
}

const adminApiPrefix = () => {
  const parsed = new URL(appConfig.apiBase, window.location.origin)
  return parsed.pathname.replace(/\/$/, '') || '/'
}

export const getLoadedDriverTestCurls = async (pluginKey?: string) => {
  if (!pluginKey) {
    return [] as IotDriverTestCurlVO[]
  }
  const drivers = await requireService(IotDriverService).getDriverList()
  const driver = drivers.find((item) => item.driverKey === pluginKey)
  if (!driver) {
    return []
  }
  return [...toHealthTestCurl(driver), ...(driver.testCurls || [])]
}

const toHealthTestCurl = (driver: IotDriverVO): IotDriverTestCurlVO[] => {
  if (!driver.healthTestCurl) {
    return []
  }
  return [
    {
      driverKey: driver.driverKey,
      driverName: driver.name,
      driverVersion: driver.version,
      vendor: driver.vendor,
      key: 'driver-health-test',
      name: '驱动健康自检',
      description: '验证驱动是否已注册并可正常工作。',
      curl: driver.healthTestCurl
    }
  ]
}

export const renderDriverTestCurl = (testCurl: IotDriverTestCurlVO) => {
  const curl = testCurl.curl || testCurl.curlTemplate || ''
  return curl
    .replace(/\{baseUrl\}/g, apiBaseUrl())
    .replace(/\{adminApiPrefix\}/g, adminApiPrefix())
    .replace(/\{accessToken\}/g, getAccessToken() || '{accessToken}')
}
