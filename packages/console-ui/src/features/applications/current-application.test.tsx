import { fireEvent, render, screen } from '@testing-library/react'
import type { ButtonHTMLAttributes } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { CurrentApplication } from './current-application'

vi.mock('@/components/composed/catalog-action/catalog-action', () => ({
  CatalogAction: ({ elementKey: _, ...props }: { elementKey: string } & ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>保存配置</button>
  ),
}))

describe('current application configuration', () => {
  it('edits only the selected environment without rendering secrets', () => {
    const onSave = vi.fn()
    render(<CurrentApplication
      config={{
        contributorId: 'example-app',
        displayName: 'Example Application',
        apiBaseUrl: '/api',
        openApiPath: '/v3/api-docs',
        editableContributorId: 'example-app',
        capabilities: ['api'],
        hostApplication: {
          profile: 'dev',
          identityMode: 'LOCAL',
          environments: [
            {
              id: 'dev',
              active: true,
              editable: true,
              configuration: [
                { path: 'app.database.jdbcUrl', value: 'jdbc:postgresql://localhost/example', sensitive: false, environmentVariable: 'DB_JDBC_URL', configured: true },
                { path: 'app.database.password', value: null, sensitive: true, environmentVariable: 'DB_PASSWORD', configured: true },
              ],
            },
            {
              id: 'prod',
              active: false,
              editable: true,
              configuration: [
                { path: 'app.database.jdbcUrl', value: null, sensitive: false, environmentVariable: 'DB_JDBC_URL', configured: false },
              ],
            },
          ],
        },
      }}
      error={null}
      onEdit={() => undefined}
      onSave={onSave}
      pending={false}
      saved={false}
    />)

    expect(screen.getByDisplayValue('example-app')).toBeInTheDocument()
    expect(screen.getByDisplayValue('jdbc:postgresql://localhost/example')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('已配置，留空保持不变')).toHaveValue('')
    fireEvent.change(screen.getByLabelText('JDBC 地址'), {
      target: { value: 'jdbc:postgresql://localhost/updated' },
    })
    fireEvent.click(screen.getByRole('button', { name: '保存配置' }))

    expect(onSave).toHaveBeenCalledWith({
      environment: 'dev',
      values: { 'app.database.jdbcUrl': 'jdbc:postgresql://localhost/updated' },
    })
    fireEvent.click(screen.getByRole('tab', { name: 'prod' }))
    expect(screen.getByPlaceholderText('由 DB_JDBC_URL 提供')).toBeInTheDocument()
    expect(screen.queryByText('development-secret')).not.toBeInTheDocument()
  })
})
