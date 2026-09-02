import type { StudioApplicationView } from '@generated/openapi/models'

import { persistApplication } from '@/features/applications/commands'

import {
  normalizeFrontendPipeline,
  toPipelineApplicationCommand,
  validateFrontendPipeline,
  type FrontendPipelineDraft,
} from './pipeline-config'

export async function persistFrontendPipeline(
  application: NonNullable<StudioApplicationView>,
  draft: FrontendPipelineDraft,
): Promise<NonNullable<StudioApplicationView>> {
  const pipeline = normalizeFrontendPipeline(draft)
  const errors = validateFrontendPipeline(pipeline)
  if (errors.length) throw new Error(errors.join('；'))
  return persistApplication(toPipelineApplicationCommand(application, pipeline))
}
