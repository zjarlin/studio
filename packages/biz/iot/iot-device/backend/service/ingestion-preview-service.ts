/**
 * 协议接入的报文预览服务：`POST /iot/ingestion/decode-preview` 与
 * `POST /iot/ingestion/encode-preview`。
 *
 * ## 为什么这里只剩一层薄壳
 *
 * 冻结 Kotlin 的 `/iot/ingestion/*` 与 `/iot/driver/*` 两组预览端点调用同一个
 * `DriverCatalog.decode()` / `DriverCatalog.encode().toPreview()`。TS 把那份判据
 * 放在驱动包（`@zjarlin/iot-driver-ui/backend` 的 `preview.ts`），这里只把
 * 「接入面板前缀」接到同一份实现上。
 *
 * 复制一份模板渲染会让两个前缀在细枝末节上分叉（`qos` 的整数原文、19 位参数、
 * 端口与属性的判形状顺序），而前端只会在某一条前缀上踩到差异。所以本文件不再
 * 持有第二套 `TemplateContext` / `qosOf` / 能力分发。
 */
import { Single } from '@zjarlin/cordis-ext/backend'
import {
  previewDriverPayload,
  type DriverPreviewBody,
  type DriverPreviewMode,
} from '@zjarlin/iot-driver-ui/backend'

/** 预览方向；与前端 `IngestionPreviewMode` 逐字一致。 */
export type IngestionPreviewMode = DriverPreviewMode

/** 解析后的请求体与同一棵树的数字原文索引。 */
export type IngestionPreviewBody = DriverPreviewBody

/**
 * 接入面板的预览服务。
 *
 * 路由层用 `receiveDriverPreviewBody()` 取「值 + 数字原文」，再用真实宿主组装
 * `LegacyHttpApplication` 跑请求；本服务不碰数据库、不建立设备连接。
 */
@Single()
export class IngestionPreviewService {
  preview(mode: IngestionPreviewMode, parsed: IngestionPreviewBody): unknown {
    return previewDriverPayload(mode, parsed)
  }
}
