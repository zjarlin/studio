import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'

// 只创建随机命名的测试库，不接受现有库名或连接串。
export async function postgresRestore(container:string, run:(url:string,restore:()=>string)=>Promise<void>) {
  assert.match(container,/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/)
  const address=execFileSync('docker',['port',container,'5432/tcp'],{encoding:'utf8'}).trim()
  assert.match(address,/^[0-9.]+:\d+$/,'需要一个明确的本机 IPv4 映射端口')
  const host=address.replace(/^0\.0\.0\.0:/,'127.0.0.1:')
  const role='studio_drill_'+crypto.randomUUID().replaceAll('-','')
  const password=crypto.randomUUID()
  const created=new Map<string,string>()
  const tool=(command:string,args:string[],input?:Buffer|string)=>execFileSync('docker',
    ['exec','-i',container,command,'-U','postgres',...args],{input,maxBuffer:256*1024*1024})
  const sql=(db:string,statement:string)=>tool('psql',['-XAt','-v','ON_ERROR_STOP=1','-d',db],statement).toString().trim()
  const identity=(db:string)=>sql(db,`SELECT oid FROM pg_database WHERE datname=current_database()
    AND datname='${db}' AND datdba='${role}'::regrole`)
  function create(suffix:string) {
    const name=`${role}_${suffix}`
    tool('createdb',['--template=template0','--owner',role,name])
    const oid=identity(name)
    assert.match(oid,/^\d+$/)
    created.set(name,oid)
    return name
  }
  const url=(db:string)=>`postgresql://${role}:${password}@${host}/${db}`
  sql('postgres',`CREATE ROLE ${role} LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE`)
  try {
    const source=create('source')
    await run(url(source),()=>{
      assert.equal(identity(source),created.get(source))
      const archive=tool('pg_dump',['-Fc','--no-privileges','-d',source])
      const target=create('restored')
      tool('pg_restore',['--single-transaction','--no-owner','--no-privileges','--role',role,'-d',target],archive)
      const inventory=`SELECT id,version,sha256,encode(sha256(archive),'hex') FROM runtime_plugin_artifact ORDER BY id,version`
      const hashes=sql(source,inventory)
      assert.equal(sql(target,inventory),hashes)
      const entries=hashes.split('\n')
      assert.equal(entries.length,3)
      for (const entry of entries) {
        const [, , expected,actual]=entry.split('|')
        assert.equal(actual,expected)
      }
      console.log('PostgreSQL 异库恢复完成，三个制品的 SHA-256 均匹配',archive.length,'字节')
      return url(target)
    })
  } finally {
    for (const [db,oid] of created) {
      assert.equal(identity(db),oid,'临时数据库身份变化，拒绝清理')
      tool('dropdb',[db])
    }
    sql('postgres',`DROP ROLE ${role}`)
  }
}
