import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AdministratorForm } from './administrator-settings'

const account = { username: 'admin', passwordConfigured: true, providerId: 'database', editable: true, restartRequired: false }

afterEach(cleanup)

describe('administrator account settings', () => {
  it('preserves password on username-only changes and requires confirmation for a new password', () => {
    const onSave = vi.fn()
    render(<AdministratorForm account={account} error={null} onEdit={() => {}} onSave={onSave} pending={false} saved={false} />)
    expect(screen.getByLabelText('新密码')).toHaveValue('')
    fireEvent.change(screen.getByLabelText('管理员用户名'), { target: { value: 'operator' } })
    fireEvent.click(screen.getByRole('button', { name: '保存管理员账号' }))
    expect(onSave).toHaveBeenLastCalledWith({ username: 'operator' })
    onSave.mockClear()
    fireEvent.change(screen.getByLabelText('新密码'), { target: { value: ' padded-secret ' } })
    fireEvent.click(screen.getByRole('button', { name: '保存管理员账号' }))
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByText('两次输入的密码不一致')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('确认新密码'), { target: { value: ' padded-secret ' } })
    fireEvent.click(screen.getByRole('button', { name: '保存管理员账号' }))
    expect(onSave).toHaveBeenLastCalledWith({ username: 'operator', password: ' padded-secret ' })
  })

  it('explains configuration precedence and prevents writes to read-only packaged hosts', () => {
    render(<AdministratorForm account={{ ...account, providerId: 'environment', restartRequired: true, editable: false }} error={null} onEdit={() => {}} onSave={() => {}} pending={false} saved={false} />)
    expect(screen.getByText(/ADMIN_USERNAME 和 ADMIN_PASSWORD_HASH 环境变量优先/)).toBeInTheDocument()
    expect(screen.getByLabelText('管理员用户名')).toBeDisabled()
    expect(screen.queryByRole('button', { name: '保存管理员账号' })).not.toBeInTheDocument()
  })
})
