import { describe, expect, test } from 'bun:test'
import { pageDescriptorOf, pageDescriptorsOf } from '../backend/pages.ts'
import type { ResourceSummary } from '../backend/resources.ts'

function resource(menu: Record<string, unknown>, code = 'demo'): ResourceSummary {
  return {
    code,
    name: '演示页面',
    source: 'lowcode',
    definition: {
      code,
      menu: { name: '演示页面', visible: true, ...menu },
      page: { type: 'crud', title: '演示页面' },
    },
  }
}

describe('低代码自举页面菜单', () => {
  test('嵌套 parentPath 会转成多级中文目录并保留完整页面地址', () => {
    const page = pageDescriptorOf(resource({
      parentPath: '/system/log',
      path: 'login-log-page',
      sort: 10,
    }))
    expect(page?.menu).toEqual({
      parentName: ['系统管理', '日志管理'],
      path: '/system/log/login-log-page',
      order: 10,
      hidden: false,
    })
  })

  test('未知路径段沿用原名称，不丢失层级', () => {
    const page = pageDescriptorOf(resource({
      parentPath: '/custom/audit',
      path: 'record',
    }))
    expect(page?.menu).toMatchObject({
      parentName: ['custom', 'audit'],
      path: '/custom/audit/record',
    })
  })

  test('显式多级 parentName 优先于路径推导', () => {
    const page = pageDescriptorOf(resource({
      parentPath: '/system/organization',
      parentName: ['系统管理', 'RBAC'],
      path: 'role-page',
      sort: 21,
    }))
    expect(page?.menu).toEqual({
      parentName: ['系统管理', 'RBAC'],
      path: '/system/organization/role-page',
      order: 21,
      hidden: false,
    })
  })

  test('绝对路径和没有路径的页面保持原语义', () => {
    const absolute = pageDescriptorOf(resource({
      parentPath: '/system',
      parentName: '系统管理',
      path: '/system/metadata',
    }))
    expect(absolute?.menu).toMatchObject({ parentName: '系统管理', path: '/system/metadata' })

    const implicit = pageDescriptorOf(resource({ parentPath: '/system' }, 'dict_data'))
    expect(implicit?.menu).toMatchObject({
      parentName: '系统管理',
      path: '/system/lc_dict_data',
    })
  })
})

test('页面描述把元数据自定义动作带入宿主视图权限清单', () => {
  const item = resource({ path: '/business/order' })
  item.definition.actions = [{
    id: 'approve', name: '审批', permission: 'order:approve', scope: 'row',
    binding: { kind: 'online-code', target: 'approve_order' },
  }]
  const page = pageDescriptorOf(item)
  expect(page?.actions).toContainEqual({ id: 'approve', name: '审批', permission: 'order:approve' })
})

test('宿主运行期元数据继续由低代码自举，数据读取另行交给宿主 RuntimeCrud', () => {
  const nativeRole: ResourceSummary = {
    code: 'system_role', name: '角色管理', source: 'runtime',
    definition: { code: 'system_role', menu: { name: '角色管理', path: '/system/role' }, page: { type: 'crud' }, table: 'system_role' },
  }
  expect(pageDescriptorOf(nativeRole)?.title).toBe('角色管理')
  expect(pageDescriptorsOf([resource({ path: '/system/role' }), nativeRole])).toHaveLength(2)
})
