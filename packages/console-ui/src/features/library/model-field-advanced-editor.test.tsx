import { render, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { FieldCommand } from '@generated/openapi/models'

import { ModelFieldAdvancedEditor } from './model-field-advanced-editor'

vi.mock('@/components/composed/select-field/select-field', () => ({
  SelectField: ({ ariaLabel, options }: {
    ariaLabel?: string
    options: Array<{ value: string; label: string }>
  }) => <div aria-label={ariaLabel}>{options.map((option) => <span key={option.value}>{option.label}</span>)}</div>,
}))

describe('ModelFieldAdvancedEditor', () => {
  it('只提供受控的自定义表单控件', () => {
    const view = render(<ModelFieldAdvancedEditor editable field={field} fields={[field]} onChange={vi.fn()} />)

    const controls = within(view.container).getByLabelText('字段表单控件')
    expect(controls).toHaveTextContent('image-upload')
    expect(controls).toHaveTextContent('file-upload')
    expect(controls).not.toHaveTextContent('map')
    expect(controls).not.toHaveTextContent('custom-render')
  })

  it('只在地址与可写经纬度组合上提供地图控件', () => {
    const address = { ...field, fieldCode: 'address', label: '地址' }
    const longitude = { ...field, fieldCode: 'longitude', label: '经度', kotlinType: 'Double' }
    const latitude = { ...field, fieldCode: 'latitude', label: '纬度', kotlinType: 'Double' }

    const view = render(<ModelFieldAdvancedEditor editable field={address} fields={[address, longitude, latitude]} onChange={vi.fn()} />)

    expect(within(view.container).getByLabelText('字段表单控件')).toHaveTextContent('map')
  })

  it('只为 JSON 序列化字段提供结构化编辑器', () => {
    const serialized = { ...field, fieldCode: 'config', kotlinType: 'example.Config', serialized: true }
    const jsonView = render(<ModelFieldAdvancedEditor editable field={serialized} fields={[serialized]} onChange={vi.fn()} />)

    expect(within(jsonView.container).getByLabelText('字段表单控件')).toHaveTextContent('json-editor')
    jsonView.unmount()

    const textView = render(<ModelFieldAdvancedEditor editable field={field} fields={[field]} onChange={vi.fn()} />)
    expect(within(textView.container).getByLabelText('字段表单控件')).not.toHaveTextContent('json-editor')
  })
})

const field: FieldCommand = {
  orderNo: 1,
  fieldCode: 'image',
  label: '图片',
  kotlinType: 'String',
  dbColumn: 'image',
}
