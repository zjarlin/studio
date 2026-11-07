// 报警统计控件的图表配置：仅做数据到 ECharts option 的纯映射，不接触 DOM。
// 白皮书 §5.7.1「统计控件：提供直方图、饼图…支持使用历史数据绘制」。

/** 按点位报警条数（直方图/柱状图），按条数降序。 */
export function metricBarOptions(rows, palette) {
  const list = (rows ?? []).filter((row) => Number(row.total) > 0)
  const sorted = [...list].sort((a, b) => Number(b.total) - Number(a.total))
  return {
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
    xAxis: {
      type: 'category',
      data: sorted.map((row) => row.metricName || row.metricCode),
      axisLabel: { interval: 0, rotate: sorted.length > 6 ? 30 : 0 }
    },
    yAxis: { type: 'value', minInterval: 1 },
    series: [
      {
        name: '报警条数',
        type: 'bar',
        data: sorted.map((row, index) => ({
          value: Number(row.total),
          itemStyle: { color: (palette ?? [])[index % (palette?.length || 1)] }
        })),
        barMaxWidth: 36
      }
    ]
  }
}

/** 按级别报警占比（饼图）；level 为原始编码，labelOf 负责本地化。 */
export function levelPieOptions(rows, labelOf, palette) {
  const counts = new Map()
  for (const row of rows ?? []) {
    const key = row.level || 'UNKNOWN'
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const data = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([key, value], index) => ({
      name: typeof labelOf === 'function' ? labelOf(key) : key,
      value,
      itemStyle: { color: (palette ?? [])[index % (palette?.length || 1)] }
    }))
  return {
    tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
    legend: { bottom: 0 },
    series: [
      {
        name: '级别占比',
        type: 'pie',
        radius: ['42%', '68%'],
        center: ['50%', '44%'],
        avoidLabelOverlap: true,
        label: { formatter: '{b}\n{c}' },
        data
      }
    ]
  }
}

/** 报警趋势（折线）：按时间桶展示条数。 */
export function trendLineOptions(buckets, formatAt) {
  const list = [...(buckets ?? [])].sort((a, b) => Number(a.bucketAt) - Number(b.bucketAt))
  return {
    tooltip: { trigger: 'axis' },
    grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
    xAxis: {
      type: 'category',
      data: list.map((item) =>
        typeof formatAt === 'function' ? formatAt(Number(item.bucketAt)) : String(item.bucketAt)
      )
    },
    yAxis: { type: 'value', minInterval: 1 },
    series: [
      {
        name: '报警条数',
        type: 'line',
        smooth: true,
        areaStyle: { opacity: 0.15 },
        data: list.map((item) => Number(item.count))
      }
    ]
  }
}
