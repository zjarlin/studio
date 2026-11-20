import request from '@ui-kit/http'
import type { EntityId } from '@ui-kit/types'

/** 通知组：收件人的唯一维护入口，策略通过 match_conditions.groupIds 引用。 */
export interface NotifyGroup {
  id?: EntityId
  tenantId?: EntityId | null
  name: string
  description?: string | null
  status: number
}

export interface NotifyGroupMember {
  id?: EntityId
  groupId: EntityId
  memberType: NotifyMemberType
  memberId: EntityId
  channel?: number | null
  contactOverride?: string | null
}

export type NotifyMemberType = 'USER' | 'ROLE'

/** 成员 ID 下拉数据源：USER 取用户，ROLE 取角色。 */
export interface MemberOption {
  id: EntityId
  label: string
}

export const NotifyGroupApi = {
  /** 指定用户候选（simple-list 返回 id/nickname）。 */
  userOptions(): Promise<Array<{ id: EntityId; nickname: string }>> {
    return request.get({ url: '/system/user/simple-list' })
  },
  /** 角色班组候选（simple-list 返回 id/name/code）。 */
  roleOptions(): Promise<Array<{ id: EntityId; name: string; code?: string }>> {
    return request.get({ url: '/system/role/simple-list' })
  },
  list(): Promise<NotifyGroup[]> {
    return request.get({ url: '/iot/notify-policy/group/list' })
  },
  save(data: NotifyGroup): Promise<EntityId> {
    return request.post({ url: '/iot/notify-policy/group/save', data })
  },
  delete(id: EntityId): Promise<boolean> {
    return request.delete({ url: '/iot/notify-policy/group/delete', params: { id } })
  },
  members(groupId: EntityId): Promise<NotifyGroupMember[]> {
    return request.get({ url: '/iot/notify-policy/group/members', params: { groupId } })
  },
  saveMember(data: NotifyGroupMember): Promise<EntityId> {
    return request.post({ url: '/iot/notify-policy/group/member/save', data })
  },
  deleteMember(id: EntityId): Promise<boolean> {
    return request.delete({ url: '/iot/notify-policy/group/member/delete', params: { id } })
  }
}

/** 成员类型：角色优先于具体人，便于按班组整体换人。 */
export const MEMBER_TYPES: Array<{ value: NotifyMemberType; label: string }> = [
  { value: 'ROLE', label: '角色 / 班组' },
  { value: 'USER', label: '指定用户' }
]
