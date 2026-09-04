import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeftIcon, SaveIcon, SettingsIcon } from 'lucide-react'
import { useEffect, useState } from 'react'

import { QueryState } from '@/components/composed/query-state/query-state'
import { Button } from '@platform/ui/components/generated/shadcn/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@platform/ui/components/generated/shadcn/dialog'
import { Input } from '@platform/ui/components/generated/shadcn/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@platform/ui/components/generated/shadcn/table'

import { settingsRegistry } from './contributions'
import type { ContributedSetting, SettingsRegistry } from './settings'

import './styles.css'

const SETTINGS_QUERY_KEY = ['console', 'settings'] as const

export function SettingsPanel({ registry = settingsRegistry }: Readonly<{ registry?: SettingsRegistry }>) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const settings = useQuery({
    enabled: open,
    queryFn: registry.load,
    queryKey: SETTINGS_QUERY_KEY,
  })
  const sources = Array.from(new Map(
    (settings.data ?? []).map((setting) => [setting.source, setting.sourceName]),
  ))
  const [selectedSource, setSelectedSource] = useState<string>()
  const activeSource = sources.some(([source]) => source === selectedSource)
    ? selectedSource
    : sources[0]?.[0]
  const activeSourceName = sources.find(([source]) => source === activeSource)?.[1] ?? '系统设置'
  const visibleSettings = (settings.data ?? []).filter((setting) => setting.source === activeSource)
  useEffect(() => {
    if (!settings.data) {
      return
    }
    setDrafts(Object.fromEntries(settings.data.map((setting) => [settingId(setting), setting.value])))
  }, [settings.data])
  const changedSources = new Set(
    (settings.data ?? [])
      .filter((setting) => (drafts[settingId(setting)] ?? setting.value) !== setting.value)
      .map((setting) => setting.source),
  )
  const changed = changedSources.size > 0
  const save = useMutation({
    mutationFn: async () => {
      const rows = (settings.data ?? [])
        .filter((setting) => changedSources.has(setting.source))
        .map((setting) => ({ ...setting, value: drafts[settingId(setting)] ?? setting.value }))
      await registry.save(rows)
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEY })
    },
  })

  return (
    <Dialog onOpenChange={(nextOpen) => {
      setOpen(nextOpen)
      if (!nextOpen) {
        save.reset()
      }
    }} open={open}>
      <DialogTrigger asChild>
        <Button className="settings-trigger" type="button" variant="ghost">
          <SettingsIcon />
          <span>设置</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="settings-dialog" showCloseButton={false}>
        <DialogTitle className="sr-only">系统设置</DialogTitle>
        <DialogDescription className="sr-only">修改系统设置并统一保存</DialogDescription>
        <aside className="settings-navigation">
          <DialogClose asChild>
            <Button className="settings-back" type="button" variant="ghost">
              <ArrowLeftIcon />
              返回应用
            </Button>
          </DialogClose>
          <nav aria-label="设置分类" className="settings-categories">
            {sources.map(([source, name]) => (
              <button
                aria-current={source === activeSource ? 'page' : undefined}
                className="settings-category"
                key={source}
                onClick={() => setSelectedSource(source)}
                type="button"
              >
                {name}
              </button>
            ))}
          </nav>
        </aside>
        <main className="settings-main">
          <form className="settings-form" onSubmit={(event) => { event.preventDefault(); save.mutate() }}>
            <div className="settings-scroll">
              <div className="settings-content">
                <h1>{activeSourceName}</h1>
                <QueryState error={settings.error} pending={settings.isPending}>
                  <SettingsTable drafts={drafts} onChange={(setting, value) => {
                    setDrafts((current) => ({ ...current, [settingId(setting)]: value }))
                    save.reset()
                  }} settings={visibleSettings} />
                </QueryState>
              </div>
            </div>
            <footer className="settings-actions">
              <span aria-live="polite" className="settings-feedback">
                {save.error?.message ?? (save.isSuccess ? '设置已保存' : '')}
              </span>
              <Button disabled={!changed || save.isPending} type="submit">
                <SaveIcon />
                保存
              </Button>
            </footer>
          </form>
        </main>
      </DialogContent>
    </Dialog>
  )
}

function SettingsTable({ drafts, onChange, settings }: Readonly<{
  drafts: Readonly<Record<string, string>>
  onChange: (setting: ContributedSetting, value: string) => void
  settings: readonly ContributedSetting[]
}>) {
  if (!settings.length) {
    return <div className="settings-empty">暂无可配置项</div>
  }

  return (
    <Table aria-label="系统设置项" className="settings-table">
      <TableHeader>
        <TableRow>
          <TableHead>字段</TableHead>
          <TableHead>中文说明</TableHead>
          <TableHead>值</TableHead>
          <TableHead>应用编号</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {settings.map((setting) => (
          <TableRow key={settingId(setting)}>
            <TableCell><code>{setting.field}</code></TableCell>
            <TableCell className="settings-description">{setting.description}</TableCell>
            <TableCell>
              <Input
                aria-label={`${setting.description}的值`}
                autoComplete={setting.sensitive ? 'new-password' : undefined}
                onChange={(event) => onChange(setting, event.target.value)}
                placeholder={setting.placeholder}
                type={setting.sensitive ? 'password' : 'text'}
                value={drafts[settingId(setting)] ?? setting.value}
              />
            </TableCell>
            <TableCell>{setting.appId ?? '全局'}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function settingId(setting: ContributedSetting): string {
  return `${setting.source}:${setting.appId ?? 'global'}:${setting.field}`
}
