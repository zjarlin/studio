import type { SystemPageParam, SystemTransport } from '../../transport.ts'

export interface UserVO {
  id: number
  username: string
  nickname: string
  deptId: number
  postIds: string[]
  email: string
  mobile: string
  sex: number
  avatar: string
  loginIp: string
  status: number
  remark: string
  loginDate: Date
  createTime: Date
}

// 查询用户管理列表

// 查询用户详情

// 新增用户

// 修改用户

// 删除用户

// 批量删除用户

// 导出用户

// 下载用户导入模板

// 公共用户页面的上传请求通过宿主客户端保留完整响应。

// 用户密码重置

// 用户状态修改

// 获取用户精简信息列表

/**
 * createUserApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createUserApi(transport: SystemTransport) {
  const request = transport

  const getUserPage = (params: SystemPageParam) => {
    return request.get({ url: '/system/user/page', params })
  }

  const getUser = (id: number) => {
    return request.get({ url: '/system/user/get?id=' + id })
  }

  const createUser = (data: UserVO) => {
    return request.post({ url: '/system/user/create', data })
  }

  const updateUser = (data: UserVO) => {
    return request.put({ url: '/system/user/update', data })
  }

  const deleteUser = (id: number) => {
    return request.delete({ url: '/system/user/delete?id=' + id })
  }

  const deleteUserList = (ids: number[]) => {
    return request.delete({ url: '/system/user/delete-list', params: { ids: ids.join(',') } })
  }

  const exportUser = (params: any) => {
    return request.download({ url: '/system/user/export-excel', params })
  }

  const importUserTemplate = () => {
    return request.download({ url: '/system/user/get-import-template' })
  }

  const importUsers = (data: FormData, updateSupport: boolean) => {
    return request.upload({ url: '/system/user/import', data, params: { updateSupport } })
  }

  const resetUserPassword = (id: number, password: string) => {
    const data = {
      id,
      password
    }
    return request.put({ url: '/system/user/update-password', data: data })
  }

  const updateUserStatus = (id: number, status: number) => {
    const data = {
      id,
      status
    }
    return request.put({ url: '/system/user/update-status', data: data })
  }

  const getSimpleUserList = (): Promise<UserVO[]> => {
    return request.get({ url: '/system/user/simple-list' })
  }

  return {
    getUserPage,
    getUser,
    createUser,
    updateUser,
    deleteUser,
    deleteUserList,
    exportUser,
    importUserTemplate,
    importUsers,
    resetUserPassword,
    updateUserStatus,
    getSimpleUserList,
  }
}
