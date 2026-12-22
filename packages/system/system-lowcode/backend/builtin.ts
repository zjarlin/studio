import type { ResourceDefinition } from './data.ts'

export type BuiltinResource = {
  code: string
  name: string
  source: 'builtin'
  definition: ResourceDefinition
}

const column = (prop: string, label: string, dbColumn: string, type: string, extra: Record<string, unknown> = {}) => ({
  prop, label, type: type === 'long' ? 'number' : type === 'boolean' ? 'switch' : 'input',
  storage: { column: dbColumn, type, ...extra },
})

/**
 * 内置元数据：不写库、无需用户登记就能让“部门-人员”左树右表页面自举。
 * 这些定义只读；管理员可在元数据管理里复制为 lowcode 元数据后二次定制。
 */
export const builtinResources: readonly BuiltinResource[] = [
  {
    code: 'system_dept',
    name: '部门',
    source: 'builtin',
    definition: {
      code: 'system_dept',
      table: 'studio_department',
      id: 'id',
      tenantColumn: 'tenant',
      menu: { name: '部门', visible: false },
      option: {
        title: '部门',
        rowKey: 'id',
        base: { status: 1 },
        column: [
          column('id', '编号', 'id', 'long', { create: false, update: false, generate: true, display: false }),
          column('name', '部门名称', 'name', 'string', { nullable: false }),
          column('parentId', '上级部门', 'parent_id', 'long'),
          column('sort', '排序', 'sort', 'long'),
          column('status', '状态', 'status', 'long'),
          column('tenant', '租户', 'tenant', 'string', { create: false, update: false, display: false }),
        ],
      },
      permissions: { read: 'system:dept:read', create: 'system:dept:create', update: 'system:dept:update', delete: 'system:dept:delete' },
    },
  },
  {
    code: 'system_person',
    name: '人员',
    source: 'builtin',
    definition: {
      code: 'system_person',
      table: 'studio_account',
      id: 'username',
      tenantColumn: 'tenant',
      menu: { name: '人员', visible: false },
      join: {
        table: 'studio_department_member',
        onColumn: 'username',
        joinColumn: 'username',
        tenantColumn: 'tenant',
        departmentColumn: 'department_id',
        departmentParam: 'departmentId',
      },
      option: {
        title: '人员',
        rowKey: 'username',
        column: [
          column('username', '账号', 'username', 'string', { create: false, update: false }),
          column('accountRole', '角色', 'account_role', 'string', { create: false, update: false }),
          column('enabled', '启用', 'enabled', 'boolean', { create: false, update: false }),
          column('tenant', '租户', 'tenant', 'string', { create: false, update: false, display: false }),
        ],
      },
      permissions: { read: 'system:user:read', create: '', update: '', delete: '' },
    },
  },
  {
    code: 'system_dept_person',
    name: '部门-人员',
    source: 'builtin',
    definition: {
      code: 'system_dept_person',
      menu: {
        name: '部门人员',
        path: '/system/organization/dept-person',
        parentPath: '/system/organization',
        parentName: ['系统管理', 'RBAC'],
        icon: 'user',
        sort: 20,
        visible: true,
        permission: 'system:dept-person:view',
      },
      page: {
        type: 'tree-table',
        title: '部门人员',
        readOnly: true,
        tree: { resource: 'system_dept', labelProp: 'name', valueProp: 'id', parentProp: 'parentId', title: '部门' },
        table: { resource: 'system_person', linkProp: 'departmentId' },
      },
    },
  },
]

