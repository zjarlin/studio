import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import type { DtoFieldCommand, LsiValidationRule } from '@generated/openapi/models'

import { ValidationRuleEditor } from './validation-rule-editor'

afterEach(cleanup)

describe('ValidationRuleEditor', () => {
  it('enables applicable metadata rules and stores their parameters', () => {
    render(<Host />)

    fireEvent.click(screen.getByRole('checkbox', { name: '最大长度 启用' }))
    const maximum = screen.getByRole('spinbutton', { name: '最大长度 最大长度' })
    fireEvent.change(maximum, { target: { value: '80' } })

    expect(screen.getByTestId('validation-value')).toHaveTextContent('"code":"maxLength"')
    expect(screen.getByTestId('validation-value')).toHaveTextContent('"value":"80"')
  })

  it('hides collection rules for text fields', () => {
    render(<Host />)

    expect(screen.getByRole('checkbox', { name: '最大长度 启用' })).toBeInTheDocument()
    expect(screen.queryByText('非空集合')).not.toBeInTheDocument()
  })
})

function Host() {
  const [validations, setValidations] = useState<LsiValidationRule[]>([])
  const field: DtoFieldCommand = { name: 'title', schema: { type: 'string' }, validations }
  return <>
    <ValidationRuleEditor
      disabled={false}
      dto={{ featureId: 1, dtoCode: 'article', name: '文章', className: 'Article', kind: 'INPUT', fields: [field] }}
      field={field}
      models={[]}
      onChange={setValidations}
      rules={[
        { code: 'maxLength', name: '最大长度', description: '限制文本长度', predicate: 'MAX_LENGTH', supportedValueKinds: ['TEXT'], defaultMessage: '最多 {value} 个字符', parameters: [{ code: 'value', name: '最大长度', description: '允许的最大字符数', kind: 'INTEGER', required: true, minimum: 1 }] },
        { code: 'notEmpty', name: '非空集合', description: '集合不能为空', predicate: 'EMPTY', supportedValueKinds: ['COLLECTION'], defaultMessage: '不能为空' },
      ]}
    />
    <output data-testid="validation-value">{JSON.stringify(validations)}</output>
  </>
}
