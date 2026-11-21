import type { SystemPageParam } from '@ui-kit/system-services/transport'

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
