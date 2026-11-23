import type { SystemPageParam } from '@ui-kit/system-services/transport'

/**
 * 字典端口契约（`HOST_DICT` 与 `DictDataType` / `HostDictPort`）的**唯一实现**在
 * `@zjarlin/ui-kit/shared/dict`：最低使用方是 `@ui-kit/host/dict`（派生 int/str/bool
 * 选项、`DICT_TYPE` 常量表）与 60 个页面共用的 `getDictLabel`。留在本包会让
 * `common/ui-kit → system/system-dict` 成为上行边（违反「common 不得反向依赖 system」
 * `studio/packages/README.md`），并与另外四条上行边构成 9 包环
 * （plugin-market ↔ ui-kit ↔ system-dict ↔ system-permission ↔ system-user ↔
 * runtime-crud ↔ online-openapi ↔ layout ↔ system-post）。
 *
 * 这里只做具名转导：既存 `@zjarlin/system-dict-ui/shared` 的 import 逐字不变；
 * 绑定实现（`frontend/cordis-plugin.ts`）与页面用的 VO / Service 契约仍在本包。
 */
export {
  HOST_DICT,
  type DictDataType,
  type NumberDictDataType,
  type StringDictDataType,
  type HostDictPort
} from '@zjarlin/ui-kit/shared/dict'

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
