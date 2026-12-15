import type { PageQuery, PageResult } from '@zjarlin/ui-foundation/types/api'

/** 用户列表与编辑表单共用的线上形态。 */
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

/** 用户资源的前端契约；页面只依赖这组方法，不依赖 URL 与传输实现。 */
export abstract class UserService {
  abstract getUserPage(params: PageQuery): Promise<PageResult<UserVO>>
  abstract getUser(id: number): Promise<UserVO>
  abstract createUser(data: UserVO): Promise<unknown>
  abstract updateUser(data: UserVO): Promise<unknown>
  abstract deleteUser(id: number): Promise<unknown>
  abstract deleteUserList(ids: number[]): Promise<unknown>
  abstract exportUser(params: Record<string, unknown>): Promise<Blob>
  abstract importUserTemplate(): Promise<Blob>
  abstract importUsers(data: FormData, updateSupport: boolean): Promise<unknown>
  abstract resetUserPassword(id: number, password: string): Promise<unknown>
  abstract updateUserStatus(id: number, status: number): Promise<unknown>
  abstract getSimpleUserList(): Promise<UserVO[]>
}
