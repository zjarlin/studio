import {
  deleteApplications,
  downloadApplication,
  getApplicationInfrastructureCatalog,
  listApplications,
  previewApplication,
  saveApplication,
  validateApplication,
} from '@generated/openapi/client'
import type { ApplicationInfrastructureProviderView, ApplicationPreview, StudioApplicationCommand, StudioApplicationView } from '@generated/openapi/models'

import { requireApiData } from '@/lib/http'

export async function fetchApplications(): Promise<Array<NonNullable<StudioApplicationView>>> {
  const applications = requireApiData(await listApplications(), '应用列表响应缺少 data')
  return applications.filter(isPresent)
}

export async function persistApplication(command: StudioApplicationCommand): Promise<NonNullable<StudioApplicationView>> {
  const validation = requireApiData(await validateApplication(command), '应用校验响应缺少 data')
  if (!validation.valid) throw new Error(validation.errors?.join('；') || '应用校验失败')
  return requirePresent(requireApiData(await saveApplication(command), '应用保存响应缺少 data'), '应用保存响应缺少 data')
}

export async function removeApplication(id: number): Promise<void> {
  requireApiData(await deleteApplications([id]), '应用删除响应缺少 data')
}

export async function fetchApplicationInfrastructureCatalog(): Promise<Array<NonNullable<ApplicationInfrastructureProviderView>>> {
  const providers = requireApiData(await getApplicationInfrastructureCatalog(), '基础设施目录响应缺少 data')
  return providers.filter(isPresent)
}

export async function fetchApplicationPreview(id: number): Promise<NonNullable<ApplicationPreview>> {
  return requirePresent(requireApiData(await previewApplication({ id }), '应用预览响应缺少 data'), '应用预览响应缺少 data')
}

export async function downloadApplicationArchive(id: number): Promise<Blob> {
  return downloadApplication({ id })
}

function isPresent<T>(value: T | null): value is NonNullable<T> {
  return value !== null
}

function requirePresent<T>(value: T | null | undefined, message: string): NonNullable<T> {
  if (value === null || value === undefined) throw new Error(message)
  return value
}
