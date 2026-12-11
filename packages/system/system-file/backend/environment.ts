import { z } from 'zod'
import { registerEnvironment } from '@zjarlin/config-center/shared/config'

/**
 * `@zjarlin/system-file-ui` 自己的环境键：本地存储目录与对象存储（MinIO）接入。
 *
 * 全部 optional：本发行版的文件字节落在业务库的 `platform_object_storage` 表里
 * （见 `service/file-storage.ts`），这些键是给将来接对象存储 / 本地目录的部署留的。
 * 登记不等于要求所有部署都配 —— 写死成必填会让单机包为一批没人读的键拒绝启动。
 * 同时 Windows 进程环境**存不下空值**（`$env:X = ''` 等于删除变量），空串在单机版
 * 上就是「没有这个键」，optional 正是这个语义。
 */
export const SystemFileEnvironmentSchema = z.object({
  STORAGE_PATH: z.string().trim().min(1).optional(),
  MINIO_ENDPOINT: z.string().optional(),
  MINIO_ACCESS_KEY: z.string().optional(),
  MINIO_SECRET_KEY: z.string().optional(),
  MINIO_BUCKET: z.string().optional(),
  MINIO_REGION: z.string().optional(),
})

registerEnvironment('@zjarlin/system-file-ui', SystemFileEnvironmentSchema)

declare module '@zjarlin/config-center/shared/registration' {
  interface EnvironmentRegistry {
    readonly '@zjarlin/system-file-ui': typeof SystemFileEnvironmentSchema
  }
}
