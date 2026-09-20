import request from '@/config/axios'

export interface IotDriverCapabilityVO {
  driverKey: string
  driverName: string
  driverVersion?: string
  vendor?: string
  capabilityKey: string
  name: string
  protocolKey: string
  transportType?: string
  productType?: string
  description?: string
  subscribeTopicTemplates?: string[]
  commandTopicTemplates?: string[]
  featureKeys?: string[]
  implementationClassName?: string
}

export interface IotDriverCapabilityGroupVO {
  vendor: string
  count: number
  capabilities: IotDriverCapabilityVO[]
}

export interface IotDriverRestEndpointVO {
  driverKey: string
  driverName: string
  driverVersion?: string
  vendor?: string
  paths: string[]
  internalPaths?: string[]
  externalPaths?: string[]
  methods?: string[]
  beanName?: string
  beanClassName?: string
  methodName?: string
  publicAccess?: boolean
}

export interface IotDriverTestCurlVO {
  driverKey: string
  driverName: string
  driverVersion?: string
  vendor?: string
  key: string
  name: string
  description?: string
  curlTemplate?: string
  curl?: string
}

export interface IotDriverHealthVO {
  driverKey: string
  driverName?: string
  driverVersion?: string
  vendor?: string
  status?: 'UP' | 'DEGRADED' | 'DOWN' | 'UNKNOWN' | string
  message?: string
  checkTime?: Date | string
  durationMillis?: number
  details?: Record<string, string>
}

export interface IotDriverVO {
  driverKey: string
  name: string
  vendor?: string
  version?: string
  transportType?: string
  protocolKeys?: string[]
  sourceUrl?: string
  sha256?: string
  cacheJarPath?: string
  implementationClassName?: string
  registered?: boolean
  lifecycleState?: string
  registeredTime?: Date | string
  health?: IotDriverHealthVO
  healthTestCurl?: string
  capabilities?: IotDriverCapabilityVO[]
  restEndpoints?: IotDriverRestEndpointVO[]
  testCurls?: IotDriverTestCurlVO[]
}

export interface IotDriverMatchVO {
  protocolKey: string
  autoBindable: boolean
  capability?: IotDriverCapabilityVO
  candidates?: IotDriverCapabilityVO[]
}

export const IotDriverApi = {
  getDriverList: async () => {
    return await request.get<IotDriverVO[]>({ url: '/iot/driver/list' })
  },

  getCapabilityList: async () => {
    return await request.get<IotDriverCapabilityVO[]>({ url: '/iot/driver/capability-list' })
  },

  getCapabilityGroupList: async () => {
    return await request.get<IotDriverCapabilityGroupVO[]>({ url: '/iot/driver/capability-group-list' })
  },

  getRestEndpointList: async () => {
    return await request.get<IotDriverRestEndpointVO[]>({ url: '/iot/driver/rest-endpoint-list' })
  },

  testDriver: async (driverKey: string) => {
    return await request.get<IotDriverHealthVO>({
      url: '/iot/driver/test',
      params: { driverKey }
    })
  },

  matchDriverCapability: async (protocolKey: string) => {
    return await request.get<IotDriverMatchVO>({
      url: '/iot/driver/match',
      params: { protocolKey }
    })
  }
}
