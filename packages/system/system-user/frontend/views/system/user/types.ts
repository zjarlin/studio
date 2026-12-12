/** 表单模型 = 契约里可写的列（`UserVO` 的只读列在这里不出现）。 */
export interface UserFormModel {
  id?: number
  nickname: string
  deptIds: string[]
  mobile: string
  email: string
  username: string
  /** 仅新增可见；编辑态整键不提交（空串会被后端判「密码不能为空」）。 */
  password?: string
  sex?: number
  postIds: string[]
  remark: string
  status: number
  userType?: number
}
