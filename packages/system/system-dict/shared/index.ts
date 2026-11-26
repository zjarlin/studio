import type { Token } from '@zjarlin/cordis-ext/resolver'
import type { SystemPageParam } from '@ui-kit/system-services/transport'

/**
 * 数据字典的**端口契约 + 读模型 + 协议常量**，唯一归属就是本包。
 *
 * 以前这三件事散在 `ui-kit/shared/dict.ts`（端口契约）、`ui-kit/frontend/host/dict.ts`
 * （只读访问器 + `DICT_TYPE` 常量表）与 `ui-kit/frontend/utils/dict.ts`（可变 store）。
 * 它们的共同点是「都在回答字典问题」，与 ui-kit 的组件像素无关 —— 唯一的理由只是历史上
 * 先落在那里。现在合到一处：
 *
 *   * 契约与类型（`HOST_DICT` / `DictDataType` / `HostDictPort`）：本文件；
 *   * store 与 `DICT_TYPE`：`./frontend/dict-store.ts`（入口 `@zjarlin/system-dict-ui/dict`）；
 *   * 后端精简字典的解析：`./shared/dict-data.mjs`。
 *
 * 端口契约放在这里而不是 `ui-kit/shared`：它的**最低使用方**现在是本包的 store 与插件
 * （`@ui-kit/host` 不再转发）。留在 ui-kit 只会让两处都持有同一份类型，而
 * `common → system` 的依赖方向仍然成立（页面包读端口是从本包读，不再经 ui-kit）。
 */
export const HOST_DICT: Token<HostDictPort> = Symbol.for('host:dict')

export interface DictDataType {
  dictType: string
  label: string
  value: string | number | boolean
  colorType: string
  cssClass: string
}

export interface NumberDictDataType extends DictDataType {
  value: number
}

export interface StringDictDataType extends DictDataType {
  value: string
}

export interface HostDictPort {
  /** 读取某个字典类型的原始选项；未加载时返回 undefined。 */
  getDictOptions: (dictType: string) => DictDataType[] | undefined
  /** 读取整份字典表（dictType -> 选项），供需要枚举全部字典类型的表单使用。 */
  getDictMap?: () => Record<string, DictDataType[]> | undefined
  /** 确保字典已加载（命令式调用，等于宿主 `loadDictOptions`）。 */
  loadDictOptions?: () => Promise<void>
  /** 强制刷新（宿主可选能力）。 */
  resetDict?: () => Promise<void>
}

/** 字典 store 的最小读模型：按 store 形状取整份字典表的代码用它。 */
export interface HostDictStoreLike {
  readonly getDictMap: Record<string, DictDataType[]> | undefined
  getDictByType: (dictType: string) => DictDataType[]
  setDictMap: () => Promise<void>
}

export interface DictTypeVO {
  id: number
  name: string
  type: string
  ownerPackage?: string
  status: number
  remark: string
  createTime: Date
}

export type DictTypeSaveVO = Omit<DictTypeVO, 'id' | 'createTime'> & {
  id?: number
}

export abstract class DictTypeService {
  abstract getSimpleDictTypeList(): Promise<DictTypeVO[]>
  abstract getDictTypePage(params: SystemPageParam): Promise<{ list: DictTypeVO[]; total: number }>
  abstract getDictType(id: number): Promise<DictTypeVO>
  abstract createDictType(data: DictTypeSaveVO): Promise<DictTypeVO>
  abstract updateDictType(data: DictTypeSaveVO): Promise<number>
  abstract deleteDictType(id: number): Promise<boolean>
  abstract deleteDictTypeList(ids: number[]): Promise<boolean>
  abstract exportDictType(params: Record<string, unknown>): Promise<Blob>
}

export interface DictDataVO {
  id: number
  sort: number
  label: string
  value: string
  dictType: string
  status: number
  colorType: string
  cssClass: string
  remark: string
  createTime: Date
}

// 新增/修改字典数据的入参：新建时还没有 id，createTime 由后端生成。
export type DictDataSaveVO = Omit<DictDataVO, 'id' | 'createTime'> & {
  id?: number
}

/**
 * 字典数据表单模型。
 *
 * 与 `DictDataSaveVO` 的差别只有 `sort` 在新建时可以为空：后端要求提交时排序必填，
 * 但表单在用户填之前没有值。这条差异属于页面表单语义，放在 `shared` 是因为
 * 表单模型本身就是页面之间的共享契约（新增/编辑复用同一份）。
 */
export type DictDataFormData = Omit<DictDataSaveVO, 'sort'> & {
  sort?: number
}

export abstract class DictDataService {
  abstract getSimpleDictDataList(): Promise<DictDataVO[]>
  abstract getDictDataPage(params: SystemPageParam): Promise<{ list: DictDataVO[]; total: number }>
  abstract getDictData(id: number): Promise<DictDataVO>
  abstract getDictDataByType(dictType: string): Promise<DictDataVO[]>
  abstract createDictData(data: DictDataSaveVO): Promise<DictDataVO>
  abstract updateDictData(data: DictDataSaveVO): Promise<number>
  abstract deleteDictData(id: number): Promise<boolean>
  abstract deleteDictDataList(ids: number[]): Promise<boolean>
  abstract exportDictData(params: Record<string, unknown>): Promise<Blob>
}
