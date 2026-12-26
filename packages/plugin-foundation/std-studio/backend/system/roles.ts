import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import { z } from 'zod'

const roles = ['admin','operator','viewer'] as const
const edit = z.object({
  id:z.coerce.number().int().min(2).max(3), code:z.enum(['operator','viewer']).optional(),
  name:z.string().trim().min(1).max(64), status:z.union([z.literal(0),z.literal(1),z.literal('0'),z.literal('1')]).transform(Number),
  sort:z.coerce.number().int().min(0).max(999999), remark:z.string().max(512).nullish(),
  type:z.coerce.number().pipe(z.literal(1)).optional(), dataScope:z.coerce.number().pipe(z.literal(1)).optional(),
})
type Row = {id:number;code:string;name:string;sort:number;status:number;remark:string;created:string;updated:string}

export class Roles {
  constructor(private readonly db:HostDatabase) {}
  async init() {
    await this.db.query(`CREATE TABLE IF NOT EXISTS studio_role (
      id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, sort INTEGER NOT NULL,
      status INTEGER NOT NULL, remark TEXT NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL)`)
    const now = String(Date.now())
    for (const [index,code] of roles.entries()) {
      await this.db.query(`INSERT INTO studio_role(id,code,name,sort,status,remark,created,updated)
        VALUES(?,?,?,?,1,'',?,?) ON CONFLICT(id) DO NOTHING`,[index+1,code,['管理员','操作员','只读用户'][index],index,now,now])
    }
  }
  async enabled(code:string) {
    const rows = await this.db.query('SELECT 1 FROM studio_role WHERE code=? AND status=1',[code])
    return rows.length === 1
  }
  async page(query:URLSearchParams) {
    const rows = await this.db.query<Row>('SELECT * FROM studio_role ORDER BY sort,id')
    const status = query.get('status__eq') ?? query.get('status')
    const matches = rows.filter(row => row.code.includes(query.get('code__like') ?? query.get('code') ?? '') &&
      row.name.includes(query.get('name__like') ?? query.get('name') ?? '') && (!status || String(row.status) === status))
    const size = Number(query.get('pageSize') || 10)
    const offset = (Number(query.get('pageNo') || 1)-1)*size
    const list = matches.slice(offset,offset+size).map(({created,updated,...row}) => ({...row,type:1,dataScope:1,createTime:Number(created),updateTime:Number(updated)}))
    return Response.json({list,total:matches.length})
  }
  async write(req:Request) {
    if (req.method !== 'PUT' || !new URL(req.url).pathname.endsWith('/update')) {
      return Response.json({code:405,msg:'底座内置角色不允许新增或删除'},{status:405})
    }
    const parsed = edit.safeParse(await req.json().catch(()=>null))
    if (!parsed.success || (parsed.data.code && roles[parsed.data.id-1] !== parsed.data.code)) {
      return Response.json({code:400,msg:'仅能修改操作员、只读用户的名称、状态、排序和备注'},{status:400})
    }
    const {name,status,sort,remark,id} = parsed.data
    const code = roles[id-1]
    await this.db.transaction(async tx => {
      await tx.query('UPDATE studio_role SET name=?,status=?,sort=?,remark=?,updated=? WHERE code=?',[name,status,sort,remark??'',String(Date.now()),code])
      if (!status) {
        await tx.query('UPDATE studio_account SET revision=revision+1 WHERE account_role=?',[code])
      }
    })
    return Response.json(true)
  }
}
