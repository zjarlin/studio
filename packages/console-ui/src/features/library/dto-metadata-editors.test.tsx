import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState, type ButtonHTMLAttributes } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LsiDtoAnnotation, LsiDtoDefaultValue, LsiDtoType } from '@generated/openapi/models'

import { AnnotationEditor } from './annotation-editor'
import { DefaultValueEditor } from './default-value-editor'
import { createKotlinType, KotlinTypeEditor } from './kotlin-type-editor'

const actionNames: Record<string, string> = {
  'studio.library.dto.type.create': '添加类型',
  'studio.library.dto.type.delete': '删除类型',
  'studio.library.dto.annotation.create': '添加注解',
  'studio.library.dto.annotation.delete': '删除注解',
  'studio.library.dto.annotation.argument.create': '添加注解参数',
  'studio.library.dto.annotation.argument.delete': '删除注解参数',
}

vi.mock('@/components/composed/catalog-action/catalog-icon-action', () => ({
  CatalogIconAction: ({ elementKey, variant: _variant, ...props }: {
    elementKey: string
    variant?: string
  } & ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props}>{actionNames[elementKey]}</button>,
}))

afterEach(cleanup)

describe('DTO metadata editors', () => {
  it('edits recursive Kotlin type arguments', () => {
    render(<KotlinTypeHost />)

    fireEvent.click(screen.getByRole('button', { name: '添加类型' }))
    fireEvent.change(screen.getByRole('textbox', { name: '类型参数 1' }), { target: { value: 'kotlin.Long' } })
    fireEvent.click(screen.getByRole('checkbox', { name: '类型参数 1可空' }))

    expect(screen.getByTestId('kotlin-type')).toHaveTextContent('"qualifiedName":"kotlin.Long"')
    expect(screen.getByTestId('kotlin-type')).toHaveTextContent('"nullable":true')
  })

  it('adds and edits structured annotations and arguments', () => {
    render(<AnnotationHost />)

    fireEvent.click(screen.getByRole('button', { name: '添加注解' }))
    fireEvent.change(screen.getByRole('textbox', { name: '类注解类型' }), { target: { value: 'kotlin.Deprecated' } })
    fireEvent.click(screen.getByRole('button', { name: '添加注解参数' }))
    fireEvent.change(screen.getByRole('textbox', { name: '类注解 1参数名' }), { target: { value: 'message' } })
    fireEvent.change(screen.getByRole('textbox', { name: '类注解 1参数值' }), { target: { value: 'legacy' } })

    expect(screen.getByTestId('annotations')).toHaveTextContent('"qualifiedName":"kotlin.Deprecated"')
    expect(screen.getByTestId('annotations')).toHaveTextContent('"name":"message"')
    expect(screen.getByTestId('annotations')).toHaveTextContent('"value":"legacy"')
  })

  it('edits a typed default value and exposes an existing unsupported declaration', () => {
    const { rerender } = render(<DefaultValueHost />)

    fireEvent.change(screen.getByRole('textbox', { name: 'DTO 字段默认值内容' }), { target: { value: 'draft' } })
    expect(screen.getByTestId('default-value')).toHaveTextContent('"value":"draft"')

    rerender(<DefaultValueEditor disabled={false} onChange={vi.fn()} value={{ kind: 'DECLARED', value: null }} />)
    expect(screen.getByRole('combobox', { name: 'DTO 字段默认值类型' })).toHaveTextContent('已声明（源码生成不支持）')
  })
})

function KotlinTypeHost() {
  const [value, setValue] = useState<LsiDtoType>(() => createKotlinType('kotlin.collections.List'))
  return <><KotlinTypeEditor disabled={false} onChange={setValue} value={value} /><output data-testid="kotlin-type">{JSON.stringify(value)}</output></>
}

function AnnotationHost() {
  const [annotations, setAnnotations] = useState<LsiDtoAnnotation[]>([])
  return <><AnnotationEditor annotations={annotations} disabled={false} label="类注解" onChange={setAnnotations} /><output data-testid="annotations">{JSON.stringify(annotations)}</output></>
}

function DefaultValueHost() {
  const [value, setValue] = useState<LsiDtoDefaultValue>({ kind: 'STRING', value: '' })
  return <><DefaultValueEditor disabled={false} onChange={setValue} value={value} /><output data-testid="default-value">{JSON.stringify(value)}</output></>
}
