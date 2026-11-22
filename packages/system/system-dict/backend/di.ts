import { inject, Single } from '@zjarlin/cordis-ext/frontend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/ui-kit/shared/http'
import type { SystemPageParam } from '@ui-kit/system-services/transport'
import { DictTypeService, type DictTypeVO, type DictTypeSaveVO } from '../shared/index.ts'
import { DictDataService, type DictDataVO, type DictDataSaveVO } from '../shared/index.ts'

@Single(DictTypeService)
export class HttpDictTypeService extends DictTypeService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getSimpleDictTypeList() {
    return this.request.get<DictTypeVO[]>({ url: '/system/dict-type/simple-list' })
  }

  getDictTypePage(params: SystemPageParam) {
    return this.request.get<{ list: DictTypeVO[]; total: number }>({ url: '/system/dict-type/page', params })
  }

  getDictType(id: number) {
    return this.request.get<DictTypeVO>({ url: '/system/dict-type/get?id=' + id })
  }

  createDictType(data: DictTypeSaveVO) {
    return this.request.post<DictTypeVO>({ url: '/system/dict-type/create', data })
  }

  updateDictType(data: DictTypeSaveVO) {
    return this.request.put<number>({ url: '/system/dict-type/update', data })
  }

  deleteDictType(id: number) {
    return this.request.delete<boolean>({ url: '/system/dict-type/delete?id=' + id })
  }

  deleteDictTypeList(ids: number[]) {
    return this.request.delete<boolean>({ url: '/system/dict-type/delete-list', params: { ids: ids.join(',') } })
  }

  exportDictType(params: Record<string, unknown>) {
    return this.request.download<Blob>({
      url: '/system/dict-type/export-excel',
      params
    })
  }
}

@Single(DictDataService)
export class HttpDictDataService extends DictDataService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getSimpleDictDataList() {
    return this.request.get<DictDataVO[]>({ url: '/system/dict-data/simple-list' })
  }

  getDictDataPage(params: SystemPageParam) {
    return this.request.get<{ list: DictDataVO[]; total: number }>({ url: '/system/dict-data/page', params })
  }

  getDictData(id: number) {
    return this.request.get<DictDataVO>({ url: '/system/dict-data/get?id=' + id })
  }

  getDictDataByType(dictType: string) {
    return this.request.get<DictDataVO[]>({ url: '/system/dict-data/type?type=' + dictType })
  }

  createDictData(data: DictDataSaveVO) {
    return this.request.post<DictDataVO>({ url: '/system/dict-data/create', data })
  }

  updateDictData(data: DictDataSaveVO) {
    return this.request.put<number>({ url: '/system/dict-data/update', data })
  }

  deleteDictData(id: number) {
    return this.request.delete<boolean>({ url: '/system/dict-data/delete?id=' + id })
  }

  deleteDictDataList(ids: number[]) {
    return this.request.delete<boolean>({ url: '/system/dict-data/delete-list', params: { ids: ids.join(',') } })
  }

  exportDictData(params: Record<string, unknown>) {
    return this.request.download<Blob>({ url: '/system/dict-data/export-excel', params })
  }
}
