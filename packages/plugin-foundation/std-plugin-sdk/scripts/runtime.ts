// Build the private runtime separately; it is never part of the public SDK tarball.
import { resolve } from 'node:path'
const root = resolve(process.argv[2], 'backend')
const result = await Bun.build({
  entrypoints: ['tgm:runtime'], target: 'bun', minify: true, external:['oracledb','mssql'],
  plugins: [{ name: 'tgm', setup(build) {
    build.onResolve({filter:/^tgm:runtime$/}, () => ({path:'runtime',namespace:'tgm'}))
    build.onLoad({filter:/.*/,namespace:'tgm'}, () => ({loader:'js',contents:[
      ['postgresDriver','driver/postgres'],['bunSqliteDriver','driver/bun-sqlite'],['bindSqlPlaceholders','sql-placeholders'],
    ].map(([name,file])=>`export {${name}} from ${JSON.stringify(resolve(root,file+'.ts'))}`).join('\n')}))
  }}],
})
if (!result.success) throw new AggregateError(result.logs)
await Bun.write(process.argv[3],result.outputs[0])
