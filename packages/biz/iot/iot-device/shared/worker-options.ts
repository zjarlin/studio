/** worker 的调节项。省略时由各采集组件使用自身的缺省值。 */
export interface WorkerOptions {
  readonly plcTimeoutMs?: number | undefined
  readonly collectionTickMs?: number | undefined
  readonly operationBatch?: number | undefined
  readonly operationPollMs?: number | undefined
  readonly collectionRetryDelayMillis?: number | undefined
  readonly retentionDays?: number
  /** 排障时可传 null，仅关闭历史清理。 */
  readonly retentionSweepIntervalMillis?: number | null
  /** 关闭 MQTT 原始帧推送接入（`IOT_PUSH_INGESTION_ENABLED`）；缺省开启。 */
  readonly pushIngestionEnabled?: boolean
  readonly logger?: Pick<Console, 'info' | 'warn' | 'error'>
}
