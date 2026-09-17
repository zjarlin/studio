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

  it('configures which tree node types display their type tag', () => {
    render(<Host />)

    const treeTableSection = screen.getByText('左树右表').closest('section')
    if (!treeTableSection) throw new Error('左树右表区块未渲染')
    fireEvent.click(within(treeTableSection).getByRole('checkbox', { name: '启用' }))
    fireEvent.change(screen.getByLabelText('左树显示类型标签的节点类型'), { target: { value: 'PROJECT, CATEGORY' } })

    expect(screen.getByTestId('route')).toHaveTextContent('"nodeTypeDisplayValues":["PROJECT","CATEGORY"]')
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

  it('配置页面与菜单显示名称并允许清空恢复模型名称', () => {
    render(<Host />)
    const name = screen.getByLabelText('页面与菜单显示名称')
    expect(name).toHaveAttribute('placeholder', '订单')
    fireEvent.change(name, { target: { value: '采购单' } })
    expect(screen.getByTestId('route')).toHaveTextContent('"displayName":"采购单"')
    expect(screen.getByTestId('route')).toHaveTextContent('"path":"/orders"')
    fireEvent.change(name, { target: { value: '' } })
    expect(screen.getByTestId('route')).toHaveTextContent('"displayName":null')
  })

  it('配置首图字段位置和列数，保留摘要和子页签', () => {
    render(<Host />)
    fireEvent.change(screen.getByLabelText('工作台首图字段'), { target: { value: 'image' } })
    fireEvent.change(screen.getByLabelText('工作台图片位置'), { target: { value: 'RIGHT' } })
    fireEvent.change(screen.getByLabelText('工作台摘要列数'), { target: { value: '2' } })
    expect(screen.getByTestId('route')).toHaveTextContent('"imageProperty":"image"')
    expect(screen.getByTestId('route')).toHaveTextContent('"imagePosition":"RIGHT"')
    expect(screen.getByTestId('route')).toHaveTextContent('"summaryColumns":2')
    expect(screen.getByTestId('route')).toHaveTextContent('"propertyPath":"deviceKey"')
    expect(screen.getByTestId('route')).toHaveTextContent('"componentKey":"example.panel"')
    fireEvent.change(screen.getByLabelText('工作台首图字段'), { target: { value: '' } })
    expect(screen.getByLabelText('工作台图片位置')).toBeDisabled()
    expect(screen.getByTestId('route')).toHaveTextContent('"imageProperty":null')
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
    detailWorkspace: { summary: [{ propertyPath: 'deviceKey', label: '标识' }], tabs: [{ tabCode: 'panel', label: '子页', source: 'CUSTOM_PANEL', componentKey: 'example.panel' }] },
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
    fields: [{ orderNo: 2, fieldCode: 'image', label: '图片', kotlinType: 'String', dbColumn: 'image', formControl: 'image-upload' }, {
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
