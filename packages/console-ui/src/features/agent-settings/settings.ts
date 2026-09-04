import { getAgentSettings, updateAgentSettings } from '@generated/openapi/client'

import { applicationRequestOptions } from '@/lib/application-client'
import { requireApiData } from '@/lib/http'
import type { Settings } from '@/spi'

const BASE_URL_FIELD = 'agent.baseUrl'
const API_KEY_FIELD = 'agent.apiKey'

const agentSettings: Settings = {
  key: 'agent',
  name: '智能体',
  order: 10,
  load: async () => {
    const value = requireApiData(
      await getAgentSettings(await applicationRequestOptions()),
      '智能体设置响应缺少数据',
    )
    return [
      {
        field: BASE_URL_FIELD,
        description: '智能体调用模型服务的地址',
        value: value.baseUrl,
        appId: null,
        placeholder: '请输入模型服务地址',
      },
      {
        field: API_KEY_FIELD,
        description: value.apiKeyConfigured
          ? '智能体调用模型服务的访问密钥，留空保持原值'
          : '智能体调用模型服务的访问密钥，首次使用必须填写',
        value: '',
        appId: null,
        sensitive: true,
        placeholder: value.apiKeyConfigured ? '已配置，留空保持原值' : '请输入访问密钥',
      },
    ]
  },
  save: async (settings) => {
    const values = new Map(settings.map((setting) => [setting.field, setting.value.trim()]))
    const baseUrl = values.get(BASE_URL_FIELD)
    if (!baseUrl) {
      throw new Error('模型服务地址不能为空')
    }
    const apiKey = values.get(API_KEY_FIELD) || null
    requireApiData(
      await updateAgentSettings({ baseUrl, apiKey }, await applicationRequestOptions()),
      '智能体设置保存响应缺少数据',
    )
  },
}

export default agentSettings
