import { useQuery } from '@tanstack/react-query'

import { PageHeader } from '@/components/composed/page-header/page-header'
import { QueryState } from '@/components/composed/query-state/query-state'
import type { CatalogPageProps } from '@/features/page-registry'

async function getText(path: string): Promise<string> {
  const response = await fetch(path)
  if (!response.ok) throw new Error(`${path} 返回 HTTP ${response.status}`)
  return response.text()
}

export default function ObservabilityPage({ route }: CatalogPageProps) {
  const health = useQuery({ queryKey: ['observability-health'], queryFn: () => getText('/actuator/health'), refetchInterval: 15_000 })
  const metrics = useQuery({ queryKey: ['observability-prometheus'], queryFn: () => getText('/actuator/prometheus'), refetchInterval: 15_000 })

  return (
    <div className="page-frame">
      <PageHeader route={route} />
      <section className="preview-panel">
        <div className="resource-section-heading"><strong>服务状态</strong><span>{health.data ?? (health.isPending ? '读取中' : '不可用')}</span></div>
        <QueryState error={metrics.error} pending={metrics.isPending}>
          <div className="resource-section-heading"><strong>Prometheus 指标</strong><small>每 15 秒刷新</small></div>
          <pre>{metrics.data}</pre>
        </QueryState>
      </section>
    </div>
  )
}
