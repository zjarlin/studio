import type { SystemTransport } from '../../transport.ts'

export interface ProfileVO {
  id: number
  username: string
  nickname: string
  dept: {
    id: number
    name: string
  }
  roles: {
    id: number
    name: string
  }[]
  posts: {
    id: number
    name: string
  }[]
  socialUsers: {
    type: number
    openid: string
  }[]
  email: string
  mobile: string
  sex: number
  avatar: string
  status: number
  remark: string
  loginIp: string
  loginDate: Date
  createTime: Date
}

export interface UserProfileUpdateReqVO {
  nickname?: string
  email?: string
  mobile?: string
  sex?: number
  avatar?: string
}

// 查询用户个人信息

// 修改用户个人信息

// 用户密码重置

/**
 * createProfileApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createProfileApi(transport: SystemTransport) {
  const request = transport

  const getUserProfile = () => {
    return request.get({ url: '/system/user/profile/get' })
  }

  const updateUserProfile = (data: UserProfileUpdateReqVO) => {
    return request.put({ url: '/system/user/profile/update', data })
  }

  const updateUserPassword = (oldPassword: string, newPassword: string) => {
    return request.put({
      url: '/system/user/profile/update-password',
      data: {
        oldPassword: oldPassword,
        newPassword: newPassword
      }
    })
  }

  return {
    getUserProfile,
    updateUserProfile,
    updateUserPassword,
  }
}
