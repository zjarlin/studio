/**
 * 线协议编解码：URL 百分号解码、multipart 解析、JSON 数字原文保真、
 * JDK `Instant.parse` 判据。
 *
 * 各文件各自对外，**不做交叉再导出**：多对一的门面会让「谁负责哪条协议」
 * 重新变成只能靠记忆的知识，而拆包的全部意义就是让它在路径上可读。
 */
export {
  boundaryOf,
  isMultipartContentType,
  isMultipartFormData,
  MULTIPART_PROBE,
  parseMultipartBody,
  parseMultipartFormData,
  installMultipartErrorFactory,
  type MultipartErrorFactory,
  type MultipartPart,
} from "./multipart.ts"
export {
  decodeUtf8LikeJdk,
  KtorUrlDecodeException,
  ktorDecodeUrlPathPart,
  ktorDecodeUrlQueryComponent,
  parseKtorSearchParams,
} from "./url-codec.ts"
export { instantMillisOrNull } from "./instant.ts"
export {
  jacksonNumberText,
  javaDoubleText,
  jsonNumberValue,
  jsonSourceFidelityAvailable,
  jsonTokenText,
  parseJsonPreservingNumbers,
  parseJsonTextPreservingNumbers,
} from "../shared/numbers.ts"
export {
  copyIntegerText,
  exactIntegerTextAt,
  integerTextFidelityAvailable,
  parseJsonPreservingIntegers,
  parseJsonWithNumberSources,
  stringifyJsonPreservingIntegers,
  type NumberSources,
} from "@zjarlin/json-kit/shared"
