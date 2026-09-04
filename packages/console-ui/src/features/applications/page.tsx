import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { StudioApplicationView } from '@generated/openapi/models'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { DataTable } from '@/components/composed/data-table/data-table'
import { QueryState } from '@/components/composed/query-state/query-state'
import type { ConsolePageProps } from '@/spi'

import {
  fetchApplicationInfrastructureCatalog,
  fetchApplications,
  fetchCurrentApplication,
  persistApplication,
  removeApplication,
  updateCurrentApplication,
} from './commands'
import { ApplicationForm } from './application-form'
import { CurrentApplication } from './current-application'
import { fetchLibraries } from '@/features/library/commands'

type Application = NonNullable<StudioApplicationView>
interface ApplicationRow {
  id: string
  name: string
  applicationCode: string
  identityMode: string
}

const CURRENT_APPLICATION_ID = 'current'

export default function ApplicationsPage({ route }: ConsolePageProps) {
  const queryClient = useQueryClient()
  const applications = useQuery({ queryKey: ['applications'], queryFn: fetchApplications })
  const currentApplication = useQuery({ queryKey: ['current-application'], queryFn: fetchCurrentApplication })
  const libraries = useQuery({ queryKey: ['libraries'], queryFn: fetchLibraries })
  const infrastructureCatalog = useQuery({ queryKey: ['application-infrastructure-catalog'], queryFn: fetchApplicationInfrastructureCatalog })
  const [selectedId, setSelectedId] = useState(CURRENT_APPLICATION_ID)
  const [creating, setCreating] = useState(false)
  const hostApplication = currentApplication.data?.hostApplication
  const currentApplicationId = currentApplication.data?.applicationId ?? (hostApplication
    ? currentApplication.data?.contributorId
    : undefined)
  const selected = creating
    ? undefined
    : applications.data?.find((item) => String(item.id) === selectedId) ?? (currentApplicationId ? undefined : applications.data?.[0])
  const showingCurrentApplication = !creating && Boolean(currentApplicationId) && selectedId === CURRENT_APPLICATION_ID
  const rows: ApplicationRow[] = [
    ...(currentApplicationId ? [{
      id: CURRENT_APPLICATION_ID,
      name: hostApplication ? currentApplication.data?.displayName ?? currentApplicationId : currentApplicationId,
      applicationCode: currentApplicationId,
      identityMode: hostApplication?.identityMode ?? '由应用定义',
    }] : []),
    ...(applications.data ?? []).map((application) => ({
      id: String(application.id),
      name: application.name,
      applicationCode: application.applicationCode,
      identityMode: application.identityMode,
    })),
  ]
  const save = useMutation({
    mutationFn: persistApplication,
    onSuccess: async (item) => {
      setCreating(false)
      setSelectedId(String(item.id))
      await queryClient.invalidateQueries({ queryKey: ['applications'] })
    },
  })
  const saveCurrent = useMutation({
    mutationFn: updateCurrentApplication,
    onSuccess: (application) => {
      queryClient.setQueryData(['current-application'], (current: typeof currentApplication.data) => (
        current ? { ...current, hostApplication: application } : current
      ))
    },
  })
  const remove = useMutation({
    mutationFn: removeApplication,
    onSuccess: async () => {
      setSelectedId(CURRENT_APPLICATION_ID)
      await queryClient.invalidateQueries({ queryKey: ['applications'] })
    },
  })

  return (
    <div className="page-frame">
      <div className="page-heading">
        <div>
          <span className="eyebrow">Studio</span>
          <h1>{route.name}</h1>
          <p>{route.description}</p>
        </div>
        <CatalogAction elementKey="studio.application.create" onClick={() => setCreating(true)} variant="primary" />
      </div>
      <QueryState
        error={applications.error ?? currentApplication.error ?? libraries.error ?? infrastructureCatalog.error}
        pending={applications.isPending || currentApplication.isPending || libraries.isPending || infrastructureCatalog.isPending}
      >
        <div className="workspace-grid application-workspace">
          <section aria-label="应用目录" className="workspace-main">
            <DataTable
              columns={[
                { key: 'name', header: '名称' },
                { key: 'applicationCode', header: '代码' },
                { key: 'identityMode', header: '身份模式' },
              ]}
              data={rows}
              emptyText="尚未创建应用"
              getRowId={(item) => item.id}
              onRowClick={(item) => {
                setCreating(false)
                setSelectedId(item.id)
              }}
              selectedRowId={creating ? undefined : selected ? String(selected.id) : showingCurrentApplication ? CURRENT_APPLICATION_ID : undefined}
            />
          </section>
          <aside aria-label="应用配置" className="inspector">
            {showingCurrentApplication && currentApplication.data ? (
              <CurrentApplication
                config={currentApplication.data}
                error={saveCurrent.error}
                key={currentApplication.dataUpdatedAt}
                onEdit={saveCurrent.reset}
                onSave={(command) => saveCurrent.mutate(command)}
                pending={saveCurrent.isPending}
                saved={saveCurrent.isSuccess}
              />
            ) : selected || creating ? (
              <ApplicationForm
                error={save.error ?? remove.error}
                initial={selected}
                key={selected?.id ?? 'new'}
                libraries={libraries.data ?? []}
                onCancel={() => {
                  setCreating(false)
                  setSelectedId(CURRENT_APPLICATION_ID)
                }}
                onDelete={selected ? () => remove.mutate(selected.id) : undefined}
                onSave={(item) => save.mutate(item)}
                pending={save.isPending || remove.isPending}
                providers={infrastructureCatalog.data ?? []}
              />
            ) : <div className="empty-state">选择应用开始配置</div>}
          </aside>
        </div>
      </QueryState>
    </div>
  )
}
