import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import { z } from 'zod'
import { identifier } from '../service/accounts.ts'

const identity = z.strictObject({tenant:identifier,user:identifier})
const change = identity.extend({
  revision:z.number().int().min(0).max(2147483646),
  departmentIds:z.array(z.string().regex(/^[1-9]\d{0,18}$/)).max(256).refine(ids=>new Set(ids).size===ids.length),
})
const reply = (data:unknown,status=200) => Response.json(data,{status,headers:{'Cache-Control':'no-store'}})
const error = (code:number,msg:string) => reply({code,msg},code)

export class DepartmentMemberships {
  constructor(private readonly db:HostDatabase) {}

  async init() {
    await this.db.query(`CREATE TABLE IF NOT EXISTS studio_department_member (
      tenant TEXT NOT NULL,username TEXT NOT NULL,department_id BIGINT NOT NULL,
      PRIMARY KEY(tenant,username,department_id),
      FOREIGN KEY(tenant,username) REFERENCES studio_account(tenant,username) ON DELETE CASCADE,
      FOREIGN KEY(tenant,department_id) REFERENCES studio_department(tenant,id) ON DELETE CASCADE)`)
    await this.db.query('CREATE INDEX IF NOT EXISTS studio_department_members ON studio_department_member(tenant,department_id)')
  }

  readonly directory = Object.freeze({
    list:(tenant:string) => this.db.query<{id:string;name:string}>(`SELECT CAST(id AS TEXT) AS id,name
      FROM studio_department WHERE tenant=? AND status=1 ORDER BY sort,studio_department.id`,[tenant]),
    memberships:async (tenant:string,user:string) => {
      const rows = await this.db.query<{id:string}>(`SELECT CAST(d.id AS TEXT) AS id FROM studio_department_member m
        JOIN studio_department d ON d.tenant=m.tenant AND d.id=m.department_id AND d.status=1
        JOIN studio_account a ON a.tenant=m.tenant AND a.username=m.username AND a.enabled=1
        WHERE m.tenant=? AND m.username=? ORDER BY d.sort,d.id`,[tenant,user])
      return rows.map(row=>row.id)
    },
  })

  async manage(req:Request) {
    if (req.method==='GET') {
      const query = new URL(req.url).searchParams
      const parsed = identity.safeParse(Object.fromEntries(query))
      if (!parsed.success || query.size!==2) { return error(400,'请指定租户和账号') }
      const {tenant,user} = parsed.data
      // 同一条查询读取版本与成员快照，避免把旧名单配上新版本。
      const rows = await this.db.query<{revision:number;id:string|null;name:string;status:number;member:string|null}>(`
        SELECT a.revision,CAST(d.id AS TEXT) AS id,d.name,d.status,m.username AS member FROM studio_account a
        LEFT JOIN studio_department d ON d.tenant=a.tenant
        LEFT JOIN studio_department_member m ON m.tenant=a.tenant AND m.username=a.username AND m.department_id=d.id
        WHERE a.tenant=? AND a.username=? ORDER BY d.sort,d.id`,[tenant,user])
      if (!rows.length) { return error(404,'账号不存在') }
      return reply({revision:rows[0].revision,departmentIds:rows.filter(row=>row.member).map(row=>row.id),
        departments:rows.filter(row=>row.id!==null).map(({id,name,status})=>({id,name,enabled:status===1}))})
    }
    if (req.method!=='POST') { return error(405,'请求方法不支持') }
    const parsed = change.safeParse(await req.json().catch(()=>null))
    if (!parsed.success) { return error(400,'请检查租户、账号、版本和部门名单，最多选择 256 个不同部门') }
    const {tenant,user,revision,departmentIds} = parsed.data
    return this.db.transaction(async tx=>{
      const pg = this.db.dialect==='postgres'
      if (pg) { await tx.query('SELECT pg_advisory_xact_lock(hashtext(?))',[`studio_department:${tenant}`]) }
      const [account] = await tx.query<{revision:number}>(`SELECT revision FROM studio_account
        WHERE tenant=? AND username=?${pg?' FOR UPDATE':''}`,[tenant,user])
      if (!account) { return error(404,'账号不存在') }
      if (account.revision!==revision) { return error(409,'账号已变更，请重新加载后重试') }
      if (departmentIds.length) {
        const allowed = await tx.query(`SELECT d.id FROM studio_department d LEFT JOIN studio_department_member m
          ON m.tenant=d.tenant AND m.department_id=d.id AND m.username=?
          WHERE d.tenant=? AND (d.status=1 OR m.username IS NOT NULL)
          AND CAST(d.id AS TEXT) IN (${departmentIds.map(()=>'?').join(',')})`,[user,tenant,...departmentIds])
        if (allowed.length!==departmentIds.length) { return error(400,'只能新增本租户已启用的部门') }
      }
      await tx.query('DELETE FROM studio_department_member WHERE tenant=? AND username=?',[tenant,user])
      if (departmentIds.length) {
        await tx.query(`INSERT INTO studio_department_member(tenant,username,department_id) VALUES ${departmentIds.map(()=>'(?,?,?)').join(',')}`,
          departmentIds.flatMap(id=>[tenant,user,id]))
      }
      await tx.query('UPDATE studio_account SET revision=revision+1 WHERE tenant=? AND username=?',[tenant,user])
      return reply(true)
    })
  }
}
