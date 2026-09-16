import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { getAdministratorAccount, updateAdministratorAccount } from '@generated/openapi/client'
import type { AdministratorAccountUpdateCommand, AdministratorAccountView } from '@generated/openapi/models'
import { Button } from '@platform/ui/components/generated/shadcn/button'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'
import { requireApiData } from '@/lib/http'

const queryKey = ['administrator-account']

export function AdministratorSettings() {
  const queryClient = useQueryClient()
  const account = useQuery({
    queryKey,
    queryFn: async () => {
      const response = await getAdministratorAccount()
      if (response.code !== 0) throw new Error(response.msg || '管理员配置读取失败')
      return response.data ?? null
    },
    retry: false,
  })
  const save = useMutation({
    mutationFn: async (command: AdministratorAccountUpdateCommand) => requireApiData(await updateAdministratorAccount(command)),
    onSuccess: (updated) => queryClient.setQueryData(queryKey, updated),
  })

  return (
    <section aria-label="管理员账号" className="resource-subsection">
      <header className="resource-section-heading"><strong>管理员账号</strong></header>
      {account.isPending && <p className="form-hint">正在读取管理员配置…</p>}
      {account.error && <FieldError>{account.error.message}</FieldError>}
      {!account.isPending && !account.error && !account.data && <p className="form-hint">当前认证方式不提供本地管理员配置。</p>}
      {account.data && <AdministratorForm
        account={account.data}
        error={save.error}
        key={account.dataUpdatedAt}
        onEdit={save.reset}
        onSave={(command) => save.mutate(command)}
        pending={save.isPending}
        saved={save.isSuccess}
      />}
    </section>
  )
}

export function AdministratorForm({ account, error, onEdit, onSave, pending, saved }: Readonly<{
  account: NonNullable<AdministratorAccountView>
  error: Error | null
  onEdit: () => void
  onSave: (command: AdministratorAccountUpdateCommand) => void
  pending: boolean
  saved: boolean
}>) {
  const [username, setUsername] = useState(account.username)
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [validation, setValidation] = useState('')
  const disabled = !account.editable || pending

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (password !== confirmation) { setValidation('两次输入的密码不一致'); return }
    const bytes = new TextEncoder().encode(password).length
    if (password && (bytes < 6 || bytes > 72)) { setValidation('密码须为 6 至 72 个 UTF-8 字节'); return }
    setValidation('')
    onSave({ username: username.trim(), ...(password ? { password } : {}) })
  }

  function edit(setter: (value: string) => void, value: string) {
    onEdit()
    setValidation('')
    setter(value)
  }

  return (
    <form className="metadata-form" onSubmit={submit}>
      <p className="form-hint">{account.restartRequired
        ? '当前应用使用环境配置认证。保存后重启生效；ADMIN_USERNAME 和 ADMIN_PASSWORD_HASH 环境变量优先。'
        : '修改当前运行应用的管理员账号，保存后立即生效。'}</p>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="administrator-username">管理员用户名</FieldLabel>
          <Input autoComplete="username" disabled={disabled} id="administrator-username" maxLength={30} onChange={(event) => edit(setUsername, event.target.value)} required value={username} />
        </Field>
        <Field>
          <FieldLabel htmlFor="administrator-password">新密码</FieldLabel>
          <Input autoComplete="new-password" disabled={disabled} id="administrator-password" onChange={(event) => edit(setPassword, event.target.value)} placeholder={account.passwordConfigured ? '已配置，留空保持不变' : '输入新密码'} type="password" value={password} />
          <FieldDescription>密码只用于设置，不会回显。</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="administrator-confirmation">确认新密码</FieldLabel>
          <Input autoComplete="new-password" disabled={disabled} id="administrator-confirmation" onChange={(event) => edit(setConfirmation, event.target.value)} type="password" value={confirmation} />
        </Field>
      </FieldGroup>
      <FieldError>{validation || error?.message}</FieldError>
      {saved && <p role="status">{account.restartRequired ? '管理员配置已保存，重启应用后生效。' : '管理员账号已更新，下次登录请使用新凭据。'}</p>}
      {account.editable ? <Button disabled={disabled || (!password && username.trim() === account.username)} type="submit">保存管理员账号</Button>
        : <p className="form-hint">当前运行方式没有可写的源码配置目录。</p>}
    </form>
  )
}
