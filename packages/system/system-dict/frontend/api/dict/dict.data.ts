import type { SystemPageParam, SystemTransport } from '@ui-kit/system-services/transport'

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

// 查询字典数据（精简)列表

// 查询字典数据列表

// 查询字典数据详情

// 根据字典类型查询字典数据

// 新增字典数据

// 修改字典数据

// 删除字典数据

// 批量删除字典数据

// 导出字典数据

/**
 * createDictDataApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createDictDataApi(transport: SystemTransport) {
  const request = transport

  const getSimpleDictDataList = () => {
    return request.get({ url: '/system/dict-data/simple-list' })
  }

  const getDictDataPage = (params: SystemPageParam) => {
    return request.get({ url: '/system/dict-data/page', params })
  }

  const getDictData = (id: number) => {
    return request.get({ url: '/system/dict-data/get?id=' + id })
  }

  const getDictDataByType = (dictType: string) => {
    return request.get({ url: '/system/dict-data/type?type=' + dictType })
  }

  const createDictData = (data: DictDataSaveVO) => {
    return request.post({ url: '/system/dict-data/create', data })
  }

  const updateDictData = (data: DictDataSaveVO) => {
    return request.put({ url: '/system/dict-data/update', data })
  }

  const deleteDictData = (id: number) => {
    return request.delete({ url: '/system/dict-data/delete?id=' + id })
  }

  const deleteDictDataList = (ids: number[]) => {
    return request.delete({ url: '/system/dict-data/delete-list', params: { ids: ids.join(',') } })
  }

  const exportDictData = (params: any) => {
    return request.download({ url: '/system/dict-data/export-excel', params })
  }

  return {
    getSimpleDictDataList,
    getDictDataPage,
    getDictData,
    getDictDataByType,
    createDictData,
    updateDictData,
    deleteDictData,
    deleteDictDataList,
    exportDictData,
  }
}
