import initSqlJs from 'sql.js'
const SQL = await initSqlJs()
const raw = new SQL.Database()
raw.run(`create table t (revision integer not null, tenant_id integer not null, primary key (tenant_id, revision))`)
for (const r of [1, 2, 9, 99, 100, 105]) raw.run('insert into t values (?, 1)', [r])
const one = (sql: string) => JSON.stringify(raw.exec(sql)[0]?.values)
console.log('by alias  :', one(`select cast(revision as text) as "revision" from t where tenant_id = 1 order by "revision" desc limit 3`))
console.log('by t.col  :', one(`select cast(revision as text) as "revision" from t where tenant_id = 1 order by "t"."revision" desc limit 3`))
