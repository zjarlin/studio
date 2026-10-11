// 运行状态只来自宿主的真实采样；设计态颜色、缺失值和过期数据不能伪装成运行中。
export function drawingReadings(scene, observations, now = Date.now()) {
  return Object.fromEntries(
    scene.nodes.map((node) => {
      const binding = node.binding
      if (!binding) {
        return [node.id, { state: 'offline', status: 'unbound' }]
      }
      const observation = observations[binding.deviceId]?.find(
        (item) => item.sample.key === binding.key
      )
      if (!observation || observation.sample.value == null) {
        return [node.id, { state: 'offline', status: 'missing' }]
      }
      const quality = String(observation.sample.quality).toLowerCase()
      if (!['good', 'ok', 'normal'].includes(quality)) {
        return [node.id, { state: 'offline', status: 'bad', quality }]
      }
      const sampledAt = observation.sample.sourceTimeMillis ?? Date.parse(observation.sampledAt)
      if (
        !Number.isFinite(sampledAt) ||
        sampledAt > now + 1000 ||
        now - sampledAt > binding.maxAgeMillis
      ) {
        return [node.id, { state: 'offline', status: 'stale', sampledAt }]
      }
      const value = observation.sample.value
      const text =
        typeof value === 'number' && Number.isFinite(value)
          ? value.toFixed(binding.decimals)
          : typeof value === 'object'
            ? JSON.stringify(value)
            : String(value)
      const state =
        binding.alarmValue && String(value) === binding.alarmValue
          ? 'alarm'
          : binding.runningValue && String(value) === binding.runningValue
            ? 'running'
            : 'idle'
      return [
        node.id,
        {
          state,
          status: 'good',
          text: text + (binding.unit ? ' ' + binding.unit : ''),
          sampledAt
        }
      ]
    })
  )
}
