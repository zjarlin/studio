import {
  addLibrary,
  addConventionFile,
  addDto,
  addModel,
  addContract,
  createLibraryFeature,
  deleteLibraries,
  deleteConventionFiles,
  deleteConstants,
  deleteDictionaries,
  deleteDtos,
  deleteFunctions,
  deleteLibraryFeature,
  deleteModels,
  deleteContracts,
  getConsoleConfig,
  getDictionary,
  listConstants,
  listDictionaries,
  listConventionFiles,
  listLibraries,
  listLibraryFeatures,
  listDtos,
  listDtoValidationRules,
  listFunctions,
  listModels,
  listContracts,
  previewLibrary,
  previewContract,
  saveConstant,
  saveDictionary,
  saveFunction,
  updateContract,
  updateLibrary,
  updateConventionFile,
  updateDto,
  updateModel,
  validateConventionFile,
  validateDto,
  updateLibraryFeature,
  validateConstant,
  validateDictionary,
  validateFunction,
  validateLibrary,
  validateLibraryFeature,
  validateModel,
  validateContract,
} from '@generated/openapi/client'
import {
  type ConstantCommand,
  type ConstantView,
  type ConventionFileCommand,
  type ConventionFileView,
  type DtoCommand,
  type LsiValidationRuleMetadata,
  type DictionaryCommand,
  type DictionaryView,
  type FunctionDefinitionCommand,
  type FunctionDefinitionView,
  type ModelCommand,
  type PageResult,
  type ContractCommand,
  type ContractView,
  type LibraryFeatureCommand,
  type LibraryFeatureView,
  type LibrarySpec,
  LibrarySpecKind,
  LibrarySpecSupportedIdentityModesItem,
  type LibraryCommand,
} from '@generated/openapi/models'

import { requireApiData } from '@/lib/http'

import { normalizeDtoCommand } from './dto-rules'
import type { LibrarySearchResources } from './library-search'

export interface CreateLibraryInput {
  displayName: string
  packagePrefix: string
  contributorId: string
  spec?: Partial<LibrarySpec>
  status?: number
  version?: number
}

export async function fetchLibraries() {
  const page = requireApiData(await listLibraries({ pageNo: 1, pageSize: 1000 }), 'Library 列表响应缺少 data')
  return (page.list ?? []).filter(isPresent)
}

export async function fetchStudioConfig() {
  return requireApiData(await getConsoleConfig(), 'Studio 配置响应缺少 data')
}

export async function fetchLibrarySearchResources(): Promise<LibrarySearchResources> {
  const [featureResult, modelResult, dtoResult, conventionResult, constantResult, dictionaryResult, functionResult, contractResult] = await Promise.all([
    listLibraryFeatures({ pageNo: 1, pageSize: 1000 }),
    listModels({ pageNumber: 1, pageSize: 1000, condition: {} }),
    listDtos(),
    listConventionFiles(),
    listConstants({}),
    listDictionaries({}),
    listFunctions({}),
    listContracts({}),
  ])
  const featurePage = requireApiData(featureResult, '功能目录响应缺少 data')
  const modelPage = requirePresent(requireApiData(modelResult, '模型目录响应缺少 data'), '模型目录响应缺少 data')
  return {
    features: (featurePage.list ?? []).filter(isPresent),
    models: modelPage.rows ?? [],
    dtos: requireApiData(dtoResult, 'DTO 目录响应缺少 data').filter(isPresent),
    conventions: requireApiData(conventionResult, '约定文件目录响应缺少 data').filter(isPresent),
    constants: requireApiData(constantResult, '常量目录响应缺少 data').filter(isPresent),
    dictionaries: requireApiData(dictionaryResult, '字典目录响应缺少 data').filter(isPresent),
    functions: requireApiData(functionResult, '函数目录响应缺少 data').filter(isPresent),
    contracts: requireApiData(contractResult, 'Service 目录响应缺少 data').filter(isPresent),
  }
}

export async function createLibrary(input: CreateLibraryInput): Promise<void> {
  const spec = input.spec ?? {}
  const packagePrefix = input.packagePrefix.trim()
  const contributorId = input.contributorId.trim()
  const command: LibraryCommand = {
    code: contributorId,
    displayName: input.displayName.trim(),
    version: input.version ?? 1,
    status: input.status ?? 1,
    spec: {
      schemaVersion: 3,
      description: spec.description?.trim() || null,
      contributorId,
      packagePrefix,
      scanPackage: spec.scanPackage?.trim() || packagePrefix,
      dependency: spec.dependency?.trim() || null,
      kind: spec.kind ?? LibrarySpecKind.BUSINESS,
      runtimeDependencies: spec.runtimeDependencies?.map((value) => value.trim()).filter(Boolean) ?? [],
      supportedIdentityModes: spec.supportedIdentityModes ?? [
        LibrarySpecSupportedIdentityModesItem.EXTERNAL_JWT,
        LibrarySpecSupportedIdentityModesItem.LOCAL,
      ],
      applicationSelectable: spec.applicationSelectable ?? true,
      dataScope: spec.dataScope ?? { tenantScoped: false, userScoped: false, departmentScoped: false },
    },
  }
  const validation = requireApiData(await validateLibrary(command), 'Library 校验响应缺少 data')
  if (!validation.valid) throw new Error(validation.errors?.join('；') || 'Library 校验失败')
  requireApiData(await addLibrary(command), 'Library 创建响应缺少 data')
}

export async function persistLibrary(command: LibraryCommand): Promise<void> {
  const validation = requireApiData(await validateLibrary(command), 'Library 校验响应缺少 data')
  if (!validation.valid) throw new Error(validation.errors?.join('；') || 'Library 校验失败')
  if (command.id == null) {
    requireApiData(await addLibrary(command), 'Library 创建响应缺少 data')
  } else {
    requireApiData(await updateLibrary(command), 'Library 保存响应缺少 data')
  }
}

export async function removeLibrary(id: number): Promise<void> {
  requireApiData(await deleteLibraries([id]), 'Library 删除响应缺少 data')
}

export async function fetchLibraryPreview(libraryId: number, featureId?: number) {
  return requireApiData(
    await previewLibrary({ id: libraryId, featureId }),
    '生成预览响应缺少 data',
  )
}

export async function fetchLibraryFeatures(libraryId: number): Promise<Array<NonNullable<LibraryFeatureView>>> {
  const page = requireApiData(
    await listLibraryFeatures({ libraryId, pageNo: 1, pageSize: 1000 }),
    '功能目录响应缺少 data',
  )
  return (page.list ?? []).filter(isPresent)
}

export async function persistLibraryFeature(command: LibraryFeatureCommand): Promise<NonNullable<LibraryFeatureView>> {
  const validation = requireApiData(
    await validateLibraryFeature(command),
    '功能目录校验响应缺少 data',
  )
  if (!validation.valid) throw new Error(validation.errors?.join('；') || '功能目录校验失败')
  const result = command.id == null
    ? await createLibraryFeature(command)
    : await updateLibraryFeature(command)
  return requirePresent(requireApiData(result, '功能目录保存响应缺少 data'), '功能目录保存响应缺少 data')
}

export async function removeLibraryFeature(id: number): Promise<void> {
  requireApiData(await deleteLibraryFeature({ id }), '功能目录删除响应缺少 data')
}

export async function fetchConstants(featureId: number): Promise<Array<NonNullable<ConstantView>>> {
  const constants = requireApiData(await listConstants({ featureId }), '常量列表响应缺少 data')
  return constants.filter(isPresent)
}

export async function persistConstant(command: ConstantCommand): Promise<NonNullable<ConstantView>> {
  const validation = requireApiData(await validateConstant(command), '常量校验响应缺少 data')
  if (!validation.valid) throw new Error(validation.errors?.join('；') || '常量校验失败')
  return requirePresent(requireApiData(await saveConstant(command), '常量保存响应缺少 data'), '常量保存响应缺少 data')
}

export async function removeConstant(id: number): Promise<void> {
  requireApiData(await deleteConstants([id]), '常量删除响应缺少 data')
}

export async function fetchDictionaries(ownerModelId?: number): Promise<Array<NonNullable<DictionaryView>>> {
  const dictionaries = requireApiData(await listDictionaries({ ownerModelId }), '字典列表响应缺少 data')
  return dictionaries.filter(isPresent)
}

export async function fetchDictionary(id: number): Promise<NonNullable<DictionaryView>> {
  const dictionary = requireApiData(await getDictionary({ id }), '字典详情响应缺少 data')
  return requirePresent(dictionary, '字典详情响应缺少 data')
}

export async function persistDictionary(command: DictionaryCommand): Promise<NonNullable<DictionaryView>> {
  const validation = requireApiData(await validateDictionary(command), '字典校验响应缺少 data')
  if (!validation.valid) throw new Error(validation.errors?.join('；') || '字典校验失败')
  return requirePresent(requireApiData(await saveDictionary(command), '字典保存响应缺少 data'), '字典保存响应缺少 data')
}

export async function removeDictionary(id: number): Promise<void> {
  requireApiData(await deleteDictionaries([id]), '字典删除响应缺少 data')
}

export async function fetchFunctions(featureId?: number): Promise<Array<NonNullable<FunctionDefinitionView>>> {
  const functions = requireApiData(await listFunctions({ featureId }), '函数列表响应缺少 data')
  return functions.filter(isPresent)
}

export async function persistFunction(command: FunctionDefinitionCommand): Promise<NonNullable<FunctionDefinitionView>> {
  const validation = requireApiData(await validateFunction(command), '函数校验响应缺少 data')
  if (!validation.valid) throw new Error(validation.errors?.join('；') || '函数校验失败')
  return requirePresent(requireApiData(await saveFunction(command), '函数保存响应缺少 data'), '函数保存响应缺少 data')
}

export async function removeFunction(id: number): Promise<void> {
  requireApiData(await deleteFunctions([id]), '函数删除响应缺少 data')
}

export async function fetchContracts(featureId: number): Promise<Array<NonNullable<ContractView>>> {
  const contracts = requireApiData(await listContracts({ featureId }), '契约列表响应缺少 data')
  return contracts.filter(isPresent)
}

export async function persistContract(command: ContractCommand): Promise<NonNullable<ContractView>> {
  const validation = requireApiData(await validateContract(command), '契约校验响应缺少 data')
  if (!validation.valid) throw new Error(validation.errors?.join('；') || '契约校验失败')
  const result = command.id == null ? await addContract(command) : await updateContract(command)
  return requirePresent(requireApiData(result, '契约保存响应缺少 data'), '契约保存响应缺少 data')
}

export async function removeContract(id: number): Promise<void> {
  requireApiData(await deleteContracts([id]), '契约删除响应缺少 data')
}

export async function fetchContractPreview(id: number) {
  return requireApiData(await previewContract({ id }), '契约预览响应缺少 data')
}

export async function fetchModels(featureId: number): Promise<ModelCommand[]> {
  const page = await fetchModelPage(featureId, 1, 1000)
  return page.rows ?? []
}

export async function fetchModelPage(featureId: number, pageNumber: number, pageSize: number): Promise<NonNullable<PageResult>> {
  return requirePresent(
    requireApiData(
      await listModels({ pageNumber, pageSize, condition: { featureId } }),
      '模型列表响应缺少 data',
    ),
    '模型列表响应缺少 data',
  ) as NonNullable<PageResult>
}

export async function fetchAllModels(): Promise<ModelCommand[]> {
  const page = requirePresent(
    requireApiData(await listModels({ pageNumber: 1, pageSize: 1000, condition: {} }), '模型目录响应缺少 data'),
    '模型目录响应缺少 data',
  )
  return page.rows ?? []
}

export async function persistModel(command: ModelCommand): Promise<void> {
  const validation = requireApiData(await validateModel(command), '模型校验响应缺少 data')
  if (!validation.valid) throw new Error(validation.errors?.join('；') || '模型校验失败')
  if (command.id == null) {
    requireApiData(await addModel(command), '模型创建响应缺少 data')
  } else {
    requireApiData(await updateModel(command), '模型保存响应缺少 data')
  }
}

export async function removeModel(id: number): Promise<void> {
  requireApiData(await deleteModels([id]), '模型删除响应缺少 data')
}

export async function fetchDtos(featureId: number): Promise<DtoCommand[]> {
  return (await fetchAllDtos()).filter((dto) => dto.featureId === featureId)
}

export async function fetchAllDtos(): Promise<DtoCommand[]> {
  return requireApiData(await listDtos(), 'DTO 列表响应缺少 data').map(normalizeDtoCommand)
}

export async function fetchDtoValidationRules(): Promise<LsiValidationRuleMetadata[]> {
  return requireApiData(await listDtoValidationRules(), 'DTO 校验规则响应缺少 data')
}

export async function persistDto(command: DtoCommand): Promise<void> {
  const validation = requireApiData(await validateDto(command), 'DTO 校验响应缺少 data')
  if (!validation.valid) throw new Error(validation.errors?.join('；') || 'DTO 校验失败')
  if (command.id == null) {
    requireApiData(await addDto(command), 'DTO 创建响应缺少 data')
  } else {
    requireApiData(await updateDto(command), 'DTO 保存响应缺少 data')
  }
}

export async function removeDto(id: number): Promise<void> {
  requireApiData(await deleteDtos([id]), 'DTO 删除响应缺少 data')
}

export async function fetchConventionFiles(featureId: number): Promise<Array<NonNullable<ConventionFileView>>> {
  const files = requireApiData(await listConventionFiles(), '约定文件列表响应缺少 data')
  return files.filter(isPresent).filter((file) => file.featureId === featureId)
}

export async function persistConventionFile(command: ConventionFileCommand): Promise<void> {
  const validation = requireApiData(await validateConventionFile(command), '约定文件校验响应缺少 data')
  if (!validation.valid) throw new Error(validation.errors?.join('；') || '约定文件校验失败')
  if (command.id == null) {
    requireApiData(await addConventionFile(command), '约定文件创建响应缺少 data')
  } else {
    requireApiData(await updateConventionFile(command), '约定文件保存响应缺少 data')
  }
}

export async function removeConventionFile(id: number): Promise<void> {
  requireApiData(await deleteConventionFiles([id]), '约定文件删除响应缺少 data')
}

function isPresent<T>(value: T | null): value is NonNullable<T> {
  return value !== null
}

function requirePresent<T>(value: T | null | undefined, message: string): NonNullable<T> {
  if (value === null || value === undefined) throw new Error(message)
  return value
}
