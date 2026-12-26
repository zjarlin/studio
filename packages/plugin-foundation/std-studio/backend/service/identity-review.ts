import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import { z } from 'zod'
import { identityReview } from '../../shared/identity-review.ts'

const ids = z.string().regex(/^\d+$/).array()
const userHistory = z.object({id:z.string(),username:z.string(),status:z.number(),roles:ids,targetDepartments:ids,targetPosts:ids})
const roleHistory = z.object({id:z.string(),code:z.string(),name:z.string().nullable(),status:z.number(),
  dataScope:z.number().nullable(),targetScopeDepartments:ids,menus:z.array(z.object({permission:z.string().nullable()}))})

export async function reviewIdentity(db:HostDatabase,tenant:string,user:string) {
  const username = db.dialect==='postgres' ? `(CAST(payload AS jsonb)->>'username')` : `json_extract(payload,'$.username')`
  const matches = await db.query<{source_tenant:string;payload:string}>(`SELECT source_tenant,payload FROM studio_legacy_identity
    WHERE tenant=? AND kind='user' AND ${username}=?`,[tenant,user])
  if (!matches.length) { return null }
  if (matches.length!==1) { throw Error('历史账号不唯一') }
  const {source_tenant:sourceTenant,payload} = matches[0]
  const account = userHistory.parse(JSON.parse(payload))
  const roles = await db.query<{old_id:string;payload:string}>(`SELECT old_id,payload FROM studio_legacy_identity
    WHERE tenant=? AND source_tenant=? AND kind='role'`,[tenant,sourceTenant])
  const byId = new Map(roles.map(row => [row.old_id,row.payload]))
  const assigned = account.roles.map(id => {
    const role = roleHistory.parse(JSON.parse(byId.get(id) ?? 'null'))
    if (role.id!==id) { throw Error('历史角色编号不一致') }
    return role
  })
  async function labels(table:'studio_department'|'studio_post',keys:string[]) {
    const names = new Map<string,string>()
    if (keys.length) {
      const rows = await db.query<{id:string;name:string}>(`SELECT CAST(id AS TEXT) AS id,name FROM ${table} WHERE tenant=?`,[tenant])
      for (const row of rows) { names.set(row.id,row.name) }
    }
    return (id:string) => `${names.get(id) || '未找到名称'} (#${id})`
  }
  const department = await labels('studio_department',[...account.targetDepartments,...assigned.flatMap(role=>role.targetScopeDepartments)])
  const post = await labels('studio_post',account.targetPosts)
  return identityReview.parse({sourceTenant,id:account.id,status:account.status,
    departments:account.targetDepartments.map(department),posts:account.targetPosts.map(post),
    roles:assigned.map(role=>({code:role.code,name:role.name,status:role.status,dataScope:role.dataScope,
      departments:role.targetScopeDepartments.map(department),
      permissions:[...new Set(role.menus.flatMap(m=>m.permission?.split('\n') ?? []).map(text=>text.trim()).filter(Boolean))]})),
  })
}
