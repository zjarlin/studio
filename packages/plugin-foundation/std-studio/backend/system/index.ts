import type { Context } from '@deepseek-ai/cordis'
import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import type { PluginRoutes } from '../service/routes.ts'
import { Roles } from './roles.ts'
import { PluginRoles } from './plugin-roles.ts'
import { Tenants } from './tenants.ts'
import { Audit } from './audit.ts'
import { Organization } from './organization.ts'
import { DepartmentMemberships } from './department-memberships.ts'
import { Views } from './views.ts'
import { MenuCatalogStore } from './menu-catalog.ts'
import { RolePermissions } from './role-permissions.ts'
import pages from './pages.json'
import { domainMetadataOf, domainResourceOf } from './domain-resources.ts'

const deny = () => Response.json({code:403,msg:'仅管理员可访问系统管理'},{status:403})
const unsupported = () => Response.json({code:405,msg:'请求方法不支持'},{status:405})

export function systemServices(db:HostDatabase, existingAudit?: Audit) {
  const roles = new Roles(db)
  const pluginRoles = new PluginRoles(db)
  const tenants = new Tenants(db)
  const audit = existingAudit ?? new Audit(db)
  const organization = new Organization(db)
  const departments = new DepartmentMemberships(db)
  const views = new Views(db)
  const menuCatalog = new MenuCatalogStore(db)
  const rolePermissions = new RolePermissions(db)
  const plugin = {name:'system-management', inject:['std:http','std:db'], async apply(ctx:Context) {
    const http = ctx.get('std:http') as Pick<PluginRoutes,'register'>
    for (const service of [roles,tenants,audit,organization,pluginRoles,departments,views,menuCatalog,rolePermissions]) { await service.init() }
    ctx.provide('std:departments',departments.directory)
    for (const kind of Object.keys(pages) as (keyof typeof pages)[]) {
      const resource = pages[kind]
      const base = `/runtime-crud/${resource.code}`
      ctx.effect(() => http.register(`${base}/metadata`,(req,principal) => {
        if (principal.role !== 'admin') { return deny() }
        if (req.method !== 'GET') { return unsupported() }
        const domain = domainResourceOf(resource.code)
        return Response.json(domain ? domainMetadataOf(domain) : resource)
      }))
      ctx.effect(() => http.register(`${base}/page`,(req,{role,tenant}) => {
        if (role !== 'admin') { return deny() }
        if (req.method !== 'GET') { return unsupported() }
        const query = new URL(req.url).searchParams
        switch (kind) {
          case 'login_log': case 'operate_log': return audit.page(kind,tenant,query)
          case 'dept': case 'post': return organization.page(kind,tenant,query)
          case 'role': return roles.page(query)
          default: return tenants.page(kind,tenant,query)
        }
      }))
      if (kind === 'login_log' || kind === 'operate_log') { continue }
      for (const [action,method] of Object.entries({create:'POST',update:'PUT',delete:'DELETE'})) {
        ctx.effect(() => http.register(`/system/${kind.replace('_','-')}/${action}`,(req,{role,tenant}) => {
          if (role !== 'admin') { return deny() }
          if (req.method !== method) { return unsupported() }
          switch (kind) {
            case 'dept': case 'post': return organization.write(kind,tenant,req)
            case 'role': return roles.write(req)
            default: return tenants.write(kind,tenant,req)
          }
        }))
      }
    }
  }}
  return {plugin,roles,tenants,audit,pluginRoles,departments,views,menuCatalog,rolePermissions}
}
