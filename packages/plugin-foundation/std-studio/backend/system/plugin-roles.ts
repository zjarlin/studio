import type { Database } from '@zjarlin/plugin-sdk/backend'
import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import { z } from 'zod'
import { grantId } from '../model/artifact.ts'
import { identifier } from '../service/accounts.ts'

type Plugin = { id:string; name:string }
const unique = (values:string[]) => new Set(values).size === values.length
const key = {
  tenant:identifier,
  code:identifier.refine(code => !['admin','operator','viewer'].includes(code.toLowerCase())),
  revision:z.number().int().min(0).max(2147483646),
}
const pluginsList = z.array(grantId).min(1).max(256).refine(unique)
const change = z.union([
  z.strictObject({...key,remove:z.literal(true),revision:key.revision.positive()}),
  z.strictObject({...key,name:z.string().trim().min(1).max(64),enabled:z.boolean(),
    plugins:pluginsList,users:z.array(identifier).max(10000).refine(unique)}),
])
type Change = z.infer<typeof change>
type Role = {code:string;name:string;enabled:boolean;revision:number;plugins:string[];users:string[]}
type RecordRow = {code:string;name:string;enabled:number;revision:number;plugins:string;username:string|null}
const response = (data:unknown,status=200) => Response.json(data,{status,headers:{'Cache-Control':'no-store'}})
const error = (code:number,msg:string) => response({code,msg},code)

export class PluginRoles {
  constructor(private readonly db:HostDatabase) {}

  async init() {
    await this.db.query(`CREATE TABLE IF NOT EXISTS studio_plugin_role (
      tenant TEXT NOT NULL REFERENCES studio_tenant(id) ON DELETE CASCADE,code TEXT NOT NULL,name TEXT NOT NULL,
      enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),plugins TEXT NOT NULL,revision INTEGER NOT NULL,
      PRIMARY KEY(tenant,code))`)
    await this.db.query(`CREATE TABLE IF NOT EXISTS studio_plugin_role_member (
      tenant TEXT NOT NULL,code TEXT NOT NULL,username TEXT NOT NULL,PRIMARY KEY(tenant,code,username),
      FOREIGN KEY(tenant,code) REFERENCES studio_plugin_role(tenant,code) ON DELETE CASCADE,
      FOREIGN KEY(tenant,username) REFERENCES studio_account(tenant,username) ON DELETE CASCADE)`)
    await this.db.query('CREATE INDEX IF NOT EXISTS studio_member_account ON studio_plugin_role_member(tenant,username)')
  }

  async operators(tenant:string,user:string):Promise<string[]> {
    const rows = await this.db.query<{plugins:string}>(`SELECT r.plugins FROM studio_plugin_role_member m
      JOIN studio_plugin_role r ON r.tenant=m.tenant AND r.code=m.code
      JOIN studio_account a ON a.tenant=m.tenant AND a.username=m.username
      WHERE m.tenant=? AND m.username=? AND r.enabled=1 AND a.enabled=1 AND a.account_role='viewer'`,[tenant,user])
    const grants = rows.flatMap(row => pluginsList.parse(JSON.parse(row.plugins)))
    return [...new Set(grants)].sort()
  }

  async manage(req:Request,plugins:Plugin[]):Promise<Response> {
    if (req.method==='GET') {
      const query = new URL(req.url).searchParams
      const tenant = identifier.safeParse(query.get('tenant'))
      if (!tenant.success || query.size!==1) { return error(400,'请指定一个租户') }
      return this.list(tenant.data,plugins)
    }
    if (req.method!=='POST') { return error(405,'请求方法不支持') }
    const parsed = change.safeParse(await req.json().catch(()=>null))
    if (!parsed.success) { return error(400,'请检查角色标识、名称、版本、插件和账号，不能使用内置角色标识') }
    const data = parsed.data
    if ('plugins' in data && data.plugins.some(key=>key.includes(':') && data.plugins.includes(key.split(':')[0]))) {
      return error(400,'同一插件请选择全部操作或单项权限，不要同时选择')
    }
    const available = new Set(plugins.map(item=>item.id))
    if ('plugins' in data && data.plugins.some(id=>!available.has(id))) {
      return error(400,'存在不可授权的插件，请刷新后重新选择')
    }
    return this.db.transaction(tx=>this.write(tx,data))
  }

  private async list(tenant:string,plugins:Plugin[]) {
    if (!(await this.db.query('SELECT 1 FROM studio_tenant WHERE id=?',[tenant])).length) { return error(404,'租户不存在') }
    const users = await this.db.query<{username:string}>(`SELECT username FROM studio_account
      WHERE tenant=? AND account_role='viewer' ORDER BY username`,[tenant])
    const rows = await this.db.query<RecordRow>(`SELECT r.code,r.name,r.enabled,r.plugins,r.revision,m.username
      FROM studio_plugin_role r LEFT JOIN studio_plugin_role_member m ON m.tenant=r.tenant AND m.code=r.code
      WHERE r.tenant=? ORDER BY r.code,m.username`,[tenant])
    const roles = new Map<string,Role>()
    for (const {username,plugins:stored,enabled,...fields} of rows) {
      const role = roles.get(fields.code) ?? {...fields,enabled:!!enabled,plugins:pluginsList.parse(JSON.parse(stored)),users:[] as string[]}
      if (username!==null) { role.users.push(username) }
      roles.set(fields.code,role)
    }
    return response({roles:[...roles.values()],plugins,users:users.map(item=>item.username)})
  }

  private async write(tx:Database,data:Change) {
    const {tenant,code,revision} = data
    const lock = this.db.dialect==='postgres' ? ' FOR UPDATE' : ''
    if (!(await tx.query(`SELECT 1 FROM studio_tenant WHERE id=?${lock}`,[tenant])).length) { return error(404,'租户不存在') }
    const [current] = await tx.query<{revision:number}>('SELECT revision FROM studio_plugin_role WHERE tenant=? AND code=?',[tenant,code])
    if ((current?.revision ?? 0)!==revision) { return error(409,'角色已变更或标识重复，请刷新后重试') }
    const users = 'users' in data ? data.users : []
    const previous = await tx.query<{username:string}>('SELECT username FROM studio_plugin_role_member WHERE tenant=? AND code=?',[tenant,code])
    const affected = [...new Set([...users,...previous.map(member=>member.username)])].sort()
    // 固定顺序锁定本租户的新旧成员；确认账号仍为只读后再替换授权。
    for (let start=0;start<affected.length;start+=500) {
      const batch = affected.slice(start,start+500)
      const found = await tx.query<{username:string}>(`SELECT username FROM studio_account WHERE tenant=? AND account_role='viewer'
        AND username IN (${batch.map(()=>'?').join(',')}) ORDER BY username${lock}`,[tenant,...batch])
      const valid = new Set(found.map(row=>row.username))
      if (batch.some(user=>!valid.has(user) && users.includes(user))) { return error(400,'只能选择本租户的只读账号') }
    }
    await tx.query('DELETE FROM studio_plugin_role_member WHERE tenant=? AND code=?',[tenant,code])
    if ('remove' in data) {
      await tx.query('DELETE FROM studio_plugin_role WHERE tenant=? AND code=?',[tenant,code])
    } else {
      await tx.query(`INSERT INTO studio_plugin_role(tenant,code,name,enabled,plugins,revision) VALUES(?,?,?,?,?,1)
        ON CONFLICT(tenant,code) DO UPDATE SET name=excluded.name,enabled=excluded.enabled,
        plugins=excluded.plugins,revision=studio_plugin_role.revision+1`,[tenant,code,data.name,Number(data.enabled),JSON.stringify(data.plugins)])
      for (let start=0;start<users.length;start+=250) {
        const batch = users.slice(start,start+250)
        await tx.query(`INSERT INTO studio_plugin_role_member(tenant,code,username) VALUES ${batch.map(()=>'(?,?,?)').join(',')}`,
          batch.flatMap(user=>[tenant,code,user]))
      }
    }
    for (let start=0;start<affected.length;start+=500) {
      const batch = affected.slice(start,start+500)
      await tx.query(`UPDATE studio_account SET revision=revision+1 WHERE tenant=? AND username IN (${batch.map(()=>'?').join(',')})`,[tenant,...batch])
    }
    return response(true)
  }
}
