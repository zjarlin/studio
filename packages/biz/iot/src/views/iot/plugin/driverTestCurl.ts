import {
  IotDriverApi,
  type IotDriverVO,
  type IotDriverTestCurlVO
} from '@iot/api/iot/driver'
import { getAccessToken } from '@ui-kit/host'

const apiBaseUrl = () => {
  const baseUrl = import.meta.env.VITE_BASE_URL || ''
  if (baseUrl && baseUrl !== '/') {
    return baseUrl.replace(/\/$/, '')
  }
  return window.location.origin
}

const adminApiPrefix = () => {
  const prefix = import.meta.env.VITE_API_URL || '/admin-api'
  return prefix.replace(/\/$/, '')
}

export const getLoadedDriverTestCurls = async (pluginKey?: string) => {
  if (!pluginKey) {
    return [] as IotDriverTestCurlVO[]
  }
  const drivers = await IotDriverApi.getDriverList()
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
