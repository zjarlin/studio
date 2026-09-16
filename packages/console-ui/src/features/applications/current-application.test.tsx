import { fireEvent, render, screen } from '@testing-library/react'
import type { ButtonHTMLAttributes } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { CurrentApplication } from './current-application'

vi.mock('./administrator-settings', () => ({ AdministratorSettings: () => <div>管理员账号</div> }))

vi.mock('@/components/composed/catalog-action/catalog-action', () => ({
  CatalogAction: ({ elementKey: _, ...props }: { elementKey: string } & ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>保存配置</button>
  ),
}))

describe('current application configuration', () => {
  it('shows the CLI application identity in a Library development host', () => {
    render(<CurrentApplication
      config={{
        contributorId: 'system-audit-model',
        applicationId: 'iot-app',
        displayName: 'system-audit-model',
        apiBaseUrl: '/',
        openApiPath: '/v3/api-docs',
        editableContributorId: 'system-audit-model',
        capabilities: ['metadata'],
        hostApplication: null,
      }}
      error={null}
      onEdit={() => undefined}
      onSave={() => undefined}
      pending={false}
      saved={false}
    />)

    expect(screen.getByRole('heading', { name: 'iot-app' })).toBeInTheDocument()
    expect(screen.getByDisplayValue('iot-app')).toBeInTheDocument()
    expect(screen.getByText(/应用身份来自 CLI 初始化/)).toBeInTheDocument()
  })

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
