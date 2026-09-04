import {
  generateFrontendSources as requestFrontendGeneration,
  listLibraryFeatures,
  listModels,
} from '@generated/openapi/client'
import type { FrontendGenerationCommand, FrontendGenerationResult, ModelCommand } from '@generated/openapi/models'

import { requireApiData } from '@/lib/http'

export type FrontendGenerationModel = ModelCommand & { id: number; featureName: string }

export async function fetchFrontendGenerationModels(libraryIds?: number[]): Promise<FrontendGenerationModel[]> {
  if (libraryIds?.length === 0) return []
  const [featureResult, modelResult] = await Promise.all([
    listLibraryFeatures({ pageNo: 1, pageSize: 1000 }),
    listModels({ pageNumber: 1, pageSize: 1000, condition: {} }),
  ])
  const features = requireApiData(featureResult, '功能目录响应缺少 data').list ?? []
  const featureNames = new Map(
    features.flatMap((feature) => feature?.id == null ? [] : [[feature.id, feature.name] as const]),
  )
  const featureIds = new Set(
    features.flatMap((feature) =>
      feature && feature.id != null && (libraryIds === undefined || libraryIds.includes(feature.libraryId))
        ? [feature.id]
        : [],
    ),
  )
  const page = requireApiData(modelResult, '模型目录响应缺少 data')
  return (page.rows ?? []).filter(
    (model): model is ModelCommand & { id: number } =>
      model.id != null &&
      featureIds.has(model.featureId) &&
      model.routeConfig?.enabledOperations?.includes('PAGE') === true,
  ).map((model) => ({ ...model, featureName: featureNames.get(model.featureId) ?? '未分组' }))
}

export async function generateFrontendSources(
  command: FrontendGenerationCommand,
): Promise<NonNullable<FrontendGenerationResult>> {
  const result = await requestFrontendGeneration(command)
  return requireApiData(result, '前端代码生成响应缺少 data')
}
