/** 任务进度条文案；宿主可以只覆盖一部分。 */
export interface JobProgressLabels {
  queued: string
  running: string
  succeeded: string
  failed: string
  cancelled: string
  waiting: string
  elapsed: string
  logs: string
  noLogs: string
  stages: string
  cancel: string
  empty: string
  stagePending: string
  stageRunning: string
  stageSucceeded: string
  stageFailed: string
  stageSkipped: string
}
