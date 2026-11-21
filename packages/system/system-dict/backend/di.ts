import { Single } from '@zjarlin/cordis-ext/frontend'
import request from '@ui-kit/http'
import type { SystemPageParam } from '@ui-kit/system-services/transport'
import { DictTypeService, type DictTypeVO, type DictTypeSaveVO } from '../shared/index.ts'
import { DictDataService, type DictDataVO, type DictDataSaveVO } from '../shared/index.ts'

@Single(DictTypeService)
export class HttpDictTypeService extends DictTypeService {
  getSimpleDictTypeList() {
    return request.get<DictTypeVO[]>({ url: '/system/dict-type/simple-list' })
  }

  getDictTypePage(params: SystemPageParam) {
    return request.get<{ list: DictTypeVO[]; total: number }>({ url: '/system/dict-type/page', params })
  }

  getDictType(id: number) {
    return request.get<DictTypeVO>({ url: '/system/dict-type/get?id=' + id })
  }

  createDictType(data: DictTypeSaveVO) {
    return request.post<DictTypeVO>({ url: '/system/dict-type/create', data })
  }

  updateDictType(data: DictTypeSaveVO) {
    return request.put<number>({ url: '/system/dict-type/update', data })
  }

  deleteDictType(id: number) {
    return request.delete<boolean>({ url: '/system/dict-type/delete?id=' + id })
  }

  deleteDictTypeList(ids: number[]) {
    return request.delete<boolean>({ url: '/system/dict-type/delete-list', params: { ids: ids.join(',') } })
  }

  exportDictType(params: Record<string, unknown>) {
    return request.download<Blob>({
      url: '/system/dict-type/export-excel',
      params
    })
  }
}

@Single(DictDataService)
export class HttpDictDataService extends DictDataService {
  getSimpleDictDataList() {
    return request.get<DictDataVO[]>({ url: '/system/dict-data/simple-list' })
  }

  getDictDataPage(params: SystemPageParam) {
    return request.get<{ list: DictDataVO[]; total: number }>({ url: '/system/dict-data/page', params })
  }

  getDictData(id: number) {
    return request.get<DictDataVO>({ url: '/system/dict-data/get?id=' + id })
  }

  getDictDataByType(dictType: string) {
    return request.get<DictDataVO[]>({ url: '/system/dict-data/type?type=' + dictType })
  }

  createDictData(data: DictDataSaveVO) {
    return request.post<DictDataVO>({ url: '/system/dict-data/create', data })
  }

  updateDictData(data: DictDataSaveVO) {
    return request.put<number>({ url: '/system/dict-data/update', data })
  }

  deleteDictData(id: number) {
    return request.delete<boolean>({ url: '/system/dict-data/delete?id=' + id })
  }

  deleteDictDataList(ids: number[]) {
    return request.delete<boolean>({ url: '/system/dict-data/delete-list', params: { ids: ids.join(',') } })
  }

  exportDictData(params: Record<string, unknown>) {
    return request.download<Blob>({ url: '/system/dict-data/export-excel', params })
  }
}
