/** 拉取采集与推送入站共用接收时间排序；同一帧内同一属性的最后值覆盖前值。 */
export function aggregateLatestInsertSql(rowCount: number, jsonParam: string, options: { updateOwner?: boolean } = {}): string {
  const row = `(?,?,?,?,${jsonParam},${jsonParam},?,?,?)`
  return `INSERT INTO iot_aggregate_latest(property_id,device_node_id,sampled_at,identifier,value,raw_value,`
    + `quality,source_time,error) VALUES ${Array(rowCount).fill(row).join(',')} `
    + `ON CONFLICT(property_id) DO UPDATE SET sampled_at = EXCLUDED.sampled_at, `
    + (options.updateOwner ? 'device_node_id = EXCLUDED.device_node_id, ' : '')
    + `identifier = EXCLUDED.identifier, value = EXCLUDED.value, `
    + `raw_value = EXCLUDED.raw_value, quality = EXCLUDED.quality, source_time = EXCLUDED.source_time, `
    + `error = EXCLUDED.error WHERE iot_aggregate_latest.sampled_at <= EXCLUDED.sampled_at`
}
