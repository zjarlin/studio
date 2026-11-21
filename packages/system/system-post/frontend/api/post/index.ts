import type { SystemPageParam, SystemTransport } from '@ui-kit/system-services/transport'

export interface PostVO {
  id?: number
  name: string
  code: string
  sort: number
  status: number
  remark: string
  createTime?: Date
}

// 查询岗位列表

// 获取岗位精简信息列表

// 查询岗位详情

// 新增岗位

// 修改岗位

// 删除岗位

// 批量删除岗位

// 导出岗位

/**
 * createPostApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createPostApi(transport: SystemTransport) {
  const request = transport

  const getPostPage = async (params: SystemPageParam) => {
    return await request.get({ url: '/system/post/page', params })
  }

  const getSimplePostList = async (): Promise<PostVO[]> => {
    return await request.get({ url: '/system/post/simple-list' })
  }

  const getPost = async (id: number) => {
    return await request.get({ url: '/system/post/get?id=' + id })
  }

  const createPost = async (data: PostVO) => {
    return await request.post({ url: '/system/post/create', data })
  }

  const updatePost = async (data: PostVO) => {
    return await request.put({ url: '/system/post/update', data })
  }

  const deletePost = async (id: number) => {
    return await request.delete({ url: '/system/post/delete?id=' + id })
  }

  const deletePostList = async (ids: number[]) => {
    return await request.delete({ url: '/system/post/delete-list', params: { ids: ids.join(',') } })
  }

  const exportPost = async (params: Record<string, unknown>) => {
    return await request.download({ url: '/system/post/export-excel', params })
  }

  return {
    getPostPage,
    getSimplePostList,
    getPost,
    createPost,
    updatePost,
    deletePost,
    deletePostList,
    exportPost,
  }
}
