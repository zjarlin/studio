/** 个人中心展示的账户档案。 */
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

/** 个人资料更新请求。 */
export interface UserProfileUpdateReqVO {
  nickname?: string
  email?: string
  mobile?: string
  sex?: number
  avatar?: string
}

/** 个人资料资源的前端契约。 */
export abstract class UserProfileService {
  abstract getUserProfile(): Promise<ProfileVO>
  abstract updateUserProfile(data: UserProfileUpdateReqVO): Promise<unknown>
  abstract updateUserPassword(oldPassword: string, newPassword: string): Promise<unknown>
}
