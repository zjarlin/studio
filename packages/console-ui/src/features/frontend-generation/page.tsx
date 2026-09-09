import { useQuery } from '@tanstack/react-query'
import { BlocksIcon } from 'lucide-react'
import { useState } from 'react'

import { PageHeader } from '@/components/composed/page-header/page-header'
import { QueryState } from '@/components/composed/query-state/query-state'
import { fetchApplications, fetchCurrentApplication } from '@/features/applications/commands'
import type { ConsolePageProps } from '@/spi'
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyDescription,
  EmptyTitle,
} from '@platform/ui/components/generated/shadcn/empty'

import { GenerationWorkbench } from './generation-workbench'
import { applicationGenerationTarget, currentGenerationTarget } from './generation-target'

import './styles.css'
import './responsive.css'

export default function FrontendGenerationPage({ route }: ConsolePageProps) {
  const applications = useQuery({ queryKey: ['applications'], queryFn: fetchApplications })
  const currentApplication = useQuery({ queryKey: ['current-application'], queryFn: fetchCurrentApplication })
  const [selectedKey, setSelectedKey] = useState<string>()
  const availableApplications = applications.data ?? []
  const contributorApplications = currentApplication.data
    ? availableApplications.filter((application) => application.contributorId === currentApplication.data.contributorId)
    : []
  const configuredCurrentApplication = currentApplication.data
    ? availableApplications.find((application) => application.applicationCode === currentApplication.data.applicationId)
      ?? (contributorApplications.length === 1 ? contributorApplications[0] : undefined)
    : undefined
  const currentTarget = currentApplication.data
    ? currentGenerationTarget(currentApplication.data, configuredCurrentApplication)
    : undefined
  const targets = [
    ...(currentTarget ? [currentTarget] : []),
    ...availableApplications
      .filter((application) => application.id !== configuredCurrentApplication?.id)
      .map(applicationGenerationTarget),
  ]
  const selected = targets.find((target) => target.key === selectedKey) ?? targets[0]

  return (
    <div className="page-frame frontend-generation-page">
      <PageHeader route={route} />
      <QueryState
        error={applications.error ?? currentApplication.error}
        pending={applications.isPending || currentApplication.isPending}
      >
        {selected ? (
          <GenerationWorkbench
            key={selected.key}
            onTargetChange={setSelectedKey}
            target={selected}
            targets={targets}
          />
        ) : <NoApplicationContext />}
      </QueryState>
    </div>
  )
}

function NoApplicationContext() {
  return (
    <Empty className="frontend-generation-empty">
      <EmptyHeader>
        <EmptyMedia variant="icon"><BlocksIcon /></EmptyMedia>
        <EmptyTitle>当前宿主没有应用上下文</EmptyTitle>
        <EmptyDescription>请从应用模块启动 Studio；Library 开发宿主只提供库元数据。</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}
