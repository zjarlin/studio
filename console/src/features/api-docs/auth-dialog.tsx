import { useEffect, useState } from 'react'

import { Button } from '@platform/ui/components/generated/shadcn/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@platform/ui/components/generated/shadcn/dialog'
import { Field, FieldLabel } from '@platform/ui/components/generated/shadcn/field'
import { Input } from '@platform/ui/components/generated/shadcn/input'

import { createAuthSession, type ApiAuthSession } from './auth-sessions'

interface AuthDialogProps {
  onChange: (value: string) => void
  onClose: () => void
  open: boolean
  token: string
  sessions: ApiAuthSession[]
  activeSessionId?: string
  onSelectSession: (session?: ApiAuthSession) => void
  onSaveSession: (session: ApiAuthSession) => void
  onRemoveSession: (id: string) => void
}

export function AuthDialog({ onChange, onClose, open, token, sessions, activeSessionId, onSelectSession, onSaveSession, onRemoveSession }: AuthDialogProps) {
  const [draft, setDraft] = useState(token)
  const [name, setName] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    const selected = sessions.find((session) => session.id === activeSessionId)
    setDraft(selected?.token ?? token)
    setName(selected?.name ?? '')
    setError('')
  }, [activeSessionId, open, sessions, token])

  function save(): void {
    try {
      const session = createAuthSession(name, draft, activeSessionId)
      onSaveSession(session)
      onSelectSession(session)
      onChange(session.token)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '登录态保存失败')
    }
  }

  return (
    <Dialog onOpenChange={(nextOpen) => !nextOpen && onClose()} open={open}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>登录态</DialogTitle>
          <DialogDescription>登录态只保存在当前页面内存中，刷新后自动清除。</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => {
          event.preventDefault()
          save()
        }}>
          <Field>
            <FieldLabel htmlFor="api-auth-name">登录态名称</FieldLabel>
            <Input id="api-auth-name" onChange={(event) => setName(event.target.value)} placeholder="例如：管理员、只读用户" value={name} />
          </Field>
          <Field>
            <FieldLabel htmlFor="api-bearer-token">Bearer Token</FieldLabel>
            <Input
              autoComplete="off"
              autoFocus
              id="api-bearer-token"
              onChange={(event) => setDraft(event.target.value)}
              placeholder="输入 Token，不含 Bearer 前缀"
              type="password"
              value={draft}
            />
          </Field>
          {error && <p className="form-error" role="alert">{error}</p>}
          {sessions.length > 0 && <div className="api-auth-session-list" aria-label="已保存登录态">{sessions.map((session) => <Button className="api-auth-session" key={session.id} onClick={() => { onSelectSession(session); setName(session.name); setDraft(session.token) }} type="button" variant="ghost"><strong>{session.name}</strong><span>{session.id === activeSessionId ? '当前使用' : 'Bearer Token'}</span></Button>)}</div>}
          <DialogFooter>
            <Button onClick={() => {
              onChange('')
              onSelectSession(undefined)
              onClose()
            }} type="button" variant="ghost">清除</Button>
            {activeSessionId && <Button onClick={() => { onRemoveSession(activeSessionId); onSelectSession(undefined); onChange(''); setName(''); setDraft('') }} type="button" variant="ghost">删除</Button>}
            <Button onClick={onClose} type="button" variant="outline">取消</Button>
            <Button type="submit">保存并启用</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
