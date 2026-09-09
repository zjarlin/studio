import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState, type ButtonHTMLAttributes } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ModelCommand, RouteCommand } from '@generated/openapi/models'

import { RouteEditor } from './route-editor'

vi.mock('@/components/composed/catalog-action/catalog-icon-action', () => ({
  CatalogIconAction: ({ elementKey, variant: _variant, ...props }: {
    elementKey: string
    variant?: string
  } & ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props}>{elementKey}</button>,
}))

vi.mock('@/components/composed/select-field/select-field', () => ({
  SelectField: ({ ariaLabel, disabled, onChange, options, value }: {
    ariaLabel?: string
    disabled?: boolean
    onChange: (value: string) => void
    options: Array<{ value: string; label: string }>
    value: string
  }) => <select aria-label={ariaLabel} disabled={disabled} onChange={(event) => onChange(event.target.value)} value={value}>
    {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select>,
}))

describe('RouteEditor', () => {
  afterEach(cleanup)

  it('shows CRUD transport metadata and limits Agent exposure to supported operations', () => {
    render(<Host />)

    expect(screen.getByText('PageResult<Order>')).toBeInTheDocument()
    expect(screen.getAllByText('List<Order>')).not.toHaveLength(0)
    expect(screen.getByRole('checkbox', { name: '新增 暴露给 Agent' })).toBeDisabled()
  })

  it('keeps tree Agent exposure in sync with the tree toggle', () => {
    render(<Host />)

    const treeSection = screen.getByText('树结构').closest('section')
    if (!treeSection) throw new Error('树结构区块未渲染')
    fireEvent.click(within(treeSection).getByRole('checkbox', { name: 'Agent' }))
    expect(screen.getByTestId('route')).toHaveTextContent('"TREE":"AUTO"')

    fireEvent.click(within(treeSection).getByRole('checkbox', { name: '启用' }))
    expect(screen.getByTestId('route')).not.toHaveTextContent('"TREE"')
  })

  it('configures a draggable tree table page from another model', () => {
    render(<Host />)

    const treeTableSection = screen.getByText('左树右表').closest('section')
    if (!treeTableSection) throw new Error('左树右表区块未渲染')
    fireEvent.click(within(treeTableSection).getByRole('checkbox', { name: '启用' }))

    expect(screen.getByTestId('route')).toHaveTextContent('"treeModelCode":"category"')
    expect(screen.getByTestId('route')).toHaveTextContent('"draggable":true')
    expect(screen.getByLabelText('左树来源模型')).toBeInTheDocument()
  })

  it('默认不生成独立菜单，开启后写入显式菜单配置', () => {
    render(<Host />)

    const menuSection = screen.getByText('菜单').closest('section')
    if (!menuSection) throw new Error('菜单区块未渲染')
    const menu = within(menuSection).getByRole('checkbox', { name: '生成独立菜单' })

    expect(menu).not.toBeChecked()
    fireEvent.click(menu)
    expect(screen.getByTestId('route')).toHaveTextContent('"menu":{"enabled":true}')

    fireEvent.click(menu)
    expect(screen.getByTestId('route')).toHaveTextContent('"menu":null')
  })

  it('可以独立配置前端表单必填而不改变实体可空性', () => {
    render(<Host />)

    fireEvent.click(screen.getByRole('checkbox', { name: '设备标识 表单必填' }))

    expect(screen.getByTestId('route')).toHaveTextContent('"formRequiredFields":["deviceKey"]')
  })

  it('可以覆盖复杂聚合根的表单风格', () => {
    render(<Host />)

    fireEvent.change(screen.getByLabelText('表单风格'), { target: { value: 'WORKSPACE' } })

    expect(screen.getByTestId('route')).toHaveTextContent('"formStyle":"WORKSPACE"')
  })

  it('保留 Id 结尾的继承字段并提供虚拟上级字段', () => {
    render(<Host />)

    expect(screen.getByRole('checkbox', { name: '外部编号 表单必填' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: '上级订单 表单必填' })).toBeInTheDocument()
  })
})

function Host() {
  const [value, setValue] = useState<RouteCommand>({
    path: '/orders',
    className: 'Order',
    modelCode: 'order',
    tree: { parentIdProperty: 'parentId', childrenProperty: 'children', keywordProperty: 'name', sortProperty: null },
    agentExposure: { operations: {} },
  })
  const model: ModelCommand = {
    featureId: 1,
    modelCode: 'order',
    name: '订单',
    packageName: 'example.order',
    className: 'Order',
    tableName: 'order',
    entityConfig: {
      inheritedProperties: [{ name: 'externalId', kotlinType: 'String', dbColumn: 'external_id', description: '外部编号' }],
    },
    fields: [{
      orderNo: 1,
      fieldCode: 'deviceKey',
      label: '设备标识',
      kotlinType: 'String',
      dbColumn: 'device_key',
    }],
  }
  const category: ModelCommand = {
    featureId: 1,
    modelCode: 'category',
    name: '分类',
    packageName: 'example.category',
    className: 'Category',
    tableName: 'category',
    fields: [],
    routeConfig: { path: '/categories' },
  }
  return <><RouteEditor editable model={model} models={[model, category]} onChange={(next) => setValue(next)} route={value} /><output data-testid="route">{JSON.stringify(value)}</output></>
}
