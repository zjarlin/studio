import { listLibraryFeatures, listModels } from '@generated/openapi/client'
import type { ModelCommand, StudioApplicationView } from '@generated/openapi/models'

import { applicationViewToCommand } from '@/features/applications/application-draft'
import { persistApplication } from '@/features/applications/commands'
import { requireApiData } from '@/lib/http'

export type FrontendGenerationModel = ModelCommand & { id: number }

export async function persistFrontendSourceDirectory(
  application: NonNullable<StudioApplicationView>,
  sourceDirectory: string,
): Promise<NonNullable<StudioApplicationView>> {
  const command = applicationViewToCommand(application)
  command.frontendSourceDirectory = sourceDirectory.trim() || null
  return persistApplication(command)
}

export async function fetchFrontendGenerationModels(libraryIds: number[]): Promise<FrontendGenerationModel[]> {
  if (!libraryIds.length) return []
  const [featureResult, modelResult] = await Promise.all([
    listLibraryFeatures({ pageNo: 1, pageSize: 1000 }),
    listModels({ pageNumber: 1, pageSize: 1000, condition: {} }),
  ])
  const features = requireApiData(featureResult, '功能目录响应缺少 data').list ?? []
  const featureIds = new Set(
    features.flatMap((feature) =>
      feature && feature.id != null && libraryIds.includes(feature.libraryId) ? [feature.id] : [],
    ),
  )
  const page = requireApiData(modelResult, '模型目录响应缺少 data')
  return (page.rows ?? []).filter(
    (model): model is FrontendGenerationModel =>
      model.id != null &&
      featureIds.has(model.featureId) &&
      model.routeConfig?.enabledOperations?.includes('PAGE') === true,
  )
}
