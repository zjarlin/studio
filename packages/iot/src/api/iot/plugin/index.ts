import request from '@/config/axios'
import type { IotDriverHealthVO } from '@iot/api/iot/driver'

// IoT 驱动包配置 VO
export interface PluginConfigVO {
  id: number // 主键ID
  pluginKey: string // 驱动编码
  name: string // 驱动名称
  description: string // 描述
  deployType: number // 部署方式
  fileName: string // 驱动包文件名
  version: string // 驱动版本
  type: number // 驱动类型
  protocol: string // 协议解析码
  status: number // 状态
  configSchema: string // 驱动配置项描述信息
  config: string // 驱动配置信息
  script: string // 驱动脚本
  fileUrl?: string // 驱动包文件服务 URL
  sha256?: string // 驱动包 SHA-256
  registered?: boolean // 驱动是否已注册成功
  lifecycleState?: string // 驱动生命周期状态
  health?: IotDriverHealthVO // 最近一次驱动健康测试结果
  healthTestCurl?: string // 驱动健康测试 curl
  createTime?: Date
  updateTime?: Date
}

export interface DriverPluginArtifactVO {
  driverKey: string
  name?: string
  version?: string
  fileName?: string
  sourceUrl: string
  sha256?: string
  enabled: boolean
}

export interface PluginConfigBatchUploadRespVO {
  fileName?: string
  success: boolean
  message?: string
  pluginKey?: string
  config?: PluginConfigVO
}

// IoT 驱动包配置 API
export const PluginConfigApi = {
  // 查询驱动包配置分页
  getPluginConfigPage: async (params: any) => {
    return await request.get<PageResult<PluginConfigVO[]>>({ url: `/iot/plugin-config/page`, params })
  },

  // 查询驱动包配置详情
  getPluginConfig: async (id: number) => {
    return await request.get<PluginConfigVO>({ url: `/iot/plugin-config/get?id=` + id })
  },

  // 新增驱动包配置
  createPluginConfig: async (data: PluginConfigVO) => {
    return await request.post({ url: `/iot/plugin-config/create`, data })
  },

  // 修改驱动包配置
  updatePluginConfig: async (data: PluginConfigVO) => {
    return await request.put({ url: `/iot/plugin-config/update`, data })
  },

  // 删除驱动包配置
  deletePluginConfig: async (id: number) => {
    return await request.delete({ url: `/iot/plugin-config/delete?id=` + id })
  },

  // 修改驱动包状态
  updatePluginStatus: async (data: any) => {
    return await request.put({ url: `/iot/plugin-config/update-status`, data })
  },

  // 重新加载已启用驱动包
  reloadPluginConfig: async () => {
    return await request.post({ url: `/iot/plugin-config/reload` })
  },

  // 启用已上传驱动包
  enableUploadedPluginConfig: async () => {
    return await request.post<number>({ url: `/iot/plugin-config/enable-uploaded` })
  },

  // 批量上传驱动包
  uploadPluginFiles: async (data: FormData) => {
    return await request.upload<PluginConfigBatchUploadRespVO[]>({
      url: `/iot/plugin-config/upload-files`,
      data
    })
  },

  // 查询已启用驱动包发布清单
  getArtifactList: async () => {
    return await request.get<DriverPluginArtifactVO[]>({ url: `/iot/plugin-config/artifact-list` })
  }
}
