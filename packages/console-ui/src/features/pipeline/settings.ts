import { fetchApplications } from '@/features/applications/commands'
import type { Settings } from '@/spi'

import { persistFrontendPipeline } from './commands'

const REPOSITORY_FIELD = 'pipeline.frontend.repository'

const pipelineSettings: Settings = {
  key: 'pipeline',
  name: '流水线',
  order: 20,
  load: async () => {
    const applications = await fetchApplications()
    return applications.map((application) => ({
      field: REPOSITORY_FIELD,
      description: '前端流水线使用的代码仓库地址',
      value: application.pipeline.frontend?.repository?.url ?? '',
      appId: application.id,
      placeholder: '请输入前端代码仓库地址',
    }))
  },
  save: async (settings) => {
    const applications = await fetchApplications()
    await Promise.all(settings.map(async (setting) => {
      const application = applications.find((candidate) => candidate.id === setting.appId)
      if (!application) {
        throw new Error(`应用不存在：${setting.appId ?? '未指定'}`)
      }
      const repositoryUrl = setting.value.trim()
      const currentUrl = application.pipeline.frontend?.repository?.url ?? ''
      if (repositoryUrl === currentUrl) {
        return
      }
      await persistFrontendPipeline(application, { repositoryUrl })
    }))
  },
}

export default pipelineSettings
