import type { SystemPageParam, SystemTransport } from '@ui-kit/system-services/transport'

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

// 查询字典（精简)列表

// 查询字典列表

// 查询字典详情

// 新增字典

// 修改字典

// 删除字典

// 批量删除字典类型

// 导出字典

/**
 * createDictTypeApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createDictTypeApi(transport: SystemTransport) {
  const request = transport

  const getSimpleDictTypeList = (): Promise<DictTypeVO[]> => {
    return request.get({ url: '/system/dict-type/simple-list' })
  }

  const getDictTypePage = (params: SystemPageParam) => {
    return request.get({ url: '/system/dict-type/page', params })
  }

  const getDictType = (id: number) => {
    return request.get({ url: '/system/dict-type/get?id=' + id })
  }

  const createDictType = (data: DictTypeSaveVO) => {
    return request.post({ url: '/system/dict-type/create', data })
  }

  const updateDictType = (data: DictTypeSaveVO) => {
    return request.put({ url: '/system/dict-type/update', data })
  }

  const deleteDictType = (id: number) => {
    return request.delete({ url: '/system/dict-type/delete?id=' + id })
  }

  const deleteDictTypeList = (ids: number[]) => {
    return request.delete({ url: '/system/dict-type/delete-list', params: { ids: ids.join(',') } })
  }

  const exportDictType = (params: Record<string, unknown>) => {
    return request.download({
      url: '/system/dict-type/export-excel',
      params
    })
  }

  return {
    getSimpleDictTypeList,
    getDictTypePage,
    getDictType,
    createDictType,
    updateDictType,
    deleteDictType,
    deleteDictTypeList,
    exportDictType,
  }
}
