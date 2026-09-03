import { fireEvent, render, screen } from '@testing-library/react'
import { useState, type ButtonHTMLAttributes } from 'react'
import { describe, expect, it, vi } from 'vitest'

import type { EntityConfigCommand } from '@generated/openapi/models'

import { EntityEditor } from './entity-editor'
import { modelPropertyNames } from './entity-property-names'

const actionNames: Record<string, string> = {
  'studio.library.model.inherited-property.create': '新增继承属性',
  'studio.library.model.inherited-property.delete': '删除继承属性',
  'studio.library.model.formula.create': '新增公式',
  'studio.library.model.formula.delete': '删除公式',
  'studio.library.model.transient.create': '新增临时属性',
  'studio.library.model.transient.delete': '删除临时属性',
}

vi.mock('@/components/composed/catalog-action/catalog-icon-action', () => ({
  CatalogIconAction: ({ elementKey, variant: _variant, ...props }: {
    elementKey: string
    variant?: string
  } & ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{actionNames[elementKey] ?? elementKey}</button>
  ),
}))

describe('EntityEditor', () => {
  it('resolves base, inherited, and model field names for route metadata', () => {
    expect(modelPropertyNames({
      featureId: 1,
      modelCode: 'order',
      name: '订单',
      className: 'Order',
      tableName: 'order',
      entityConfig: {
        baseMode: 'DEFAULT',
        baseModels: ['BASE_ENTITY', 'NAMED'],
        inheritedProperties: [{ name: 'externalId', kotlinType: 'Long', dbColumn: 'external_id' }],
        formulaProperties: [{ propertyCode: 'displayName', label: '显示名称', kotlinType: 'String', kind: 'KOTLIN', expression: 'name', nullable: false }],
        transientProperties: [{ propertyCode: 'remoteScore', label: '远程评分', kotlinType: 'Long', kind: 'RESOLVER', nullable: true }],
      },
      fields: [{ fieldCode: 'status', label: '状态', kotlinType: 'Int', dbColumn: 'status', orderNo: 1 }],
      relations: [{ orderNo: 1, relationCode: 'customer', label: '客户', relationType: 'MANY_TO_ONE' }],
    })).toEqual(['id', 'createTime', 'updateTime', 'updater', 'creator', 'name', 'externalId', 'status', 'displayName', 'remoteScore', 'customerId'])
  })

  it('edits inherited, Formula and Transient metadata through structured tables', () => {
    render(<Host />)

    fireEvent.click(screen.getByRole('button', { name: '新增继承属性' }))
    const inheritedNames = screen.getAllByLabelText('继承属性名')
    expect(inheritedNames).toHaveLength(2)
    const inheritedName = inheritedNames.at(1)
    if (!inheritedName) {
      throw new Error('新增继承属性后缺少第二行')
    }
    fireEvent.change(inheritedName, { target: { value: 'externalId' } })
    expect(inheritedName).toHaveValue('externalId')

    fireEvent.change(screen.getByLabelText('公式依赖属性'), {
      target: { value: 'firstName, lastName' },
    })
    expect(screen.getByLabelText('公式依赖属性')).toHaveValue('firstName, lastName')
    const formulaNullable = screen.getAllByRole('checkbox', { name: '可空' }).at(0)
    if (!formulaNullable) {
      throw new Error('Formula 可空选项未渲染')
    }
    fireEvent.click(formulaNullable)
    expect(screen.getAllByRole('checkbox', { name: '可空' }).at(0)).toBeChecked()
    fireEvent.change(screen.getByLabelText('公式属性说明'), {
      target: { value: '组合姓名' },
    })
    expect(screen.getByLabelText('公式属性说明')).toHaveValue('组合姓名')

    fireEvent.change(screen.getByLabelText('Transient Resolver 值类型'), {
      target: { value: 'Long' },
    })
    expect(screen.getByLabelText('Transient Resolver 值类型')).toHaveValue('Long')
    fireEvent.change(screen.getByLabelText('Transient 属性说明'), {
      target: { value: '远程计算结果' },
    })
    expect(screen.getByLabelText('Transient 属性说明')).toHaveValue('远程计算结果')
  })

  it('shows semantic base model labels without exposing internal codes', () => {
    render(
      <EntityEditor
        editable
        fields={[]}
        models={[]}
        onChange={vi.fn()}
      />,
    )

    expect(screen.getByText('基础实体')).toBeInTheDocument()
    expect(screen.queryByText('BASE_ENTITY')).not.toBeInTheDocument()
  })
})

function Host() {
  const [value, setValue] = useState<EntityConfigCommand>({
    sourceMode: 'GENERATED',
    sourceQualifiedName: null,
    baseMode: 'INHERITED',
    baseModels: [],
    superTypes: ['example.BaseEntity'],
    relationOrderings: {},
    inheritedProperties: [{
      name: 'id',
      kotlinType: 'Long',
      dbColumn: 'id',
      required: true,
      id: true,
      description: null,
      defaultValue: null,
    }],
    inheritedRelationCodes: [],
    formulaProperties: [{
      propertyCode: 'displayName',
      label: '显示名称',
      kotlinType: 'String',
      kind: 'KOTLIN',
      expression: 'firstName + lastName',
      dependencies: ['firstName'],
      nullable: false,
      description: null,
    }],
    transientProperties: [{
      propertyCode: 'remoteScore',
      label: '远程评分',
      kotlinType: 'Long',
      kind: 'RESOLVER',
      resolverValueType: null,
      nullable: false,
      description: null,
      dictionaryCode: null,
    }],
    microServiceName: null,
    inheritanceRoot: null,
    inheritanceSubtype: null,
  })

  return (
    <EntityEditor
      editable
      fields={[]}
      models={[]}
      onChange={setValue}
      value={value}
    />
  )
}
