/** OPC UA 协议层纯半边：字符串解析与值转换，浏览器可导入（不碰 node-opcua / node:*）。 */
export {
  parseOpcUaConnection,
  POLICY_URIS,
  type OpcUaSecuritySettings,
  type SecurityPolicyName,
  type SecurityModeName,
} from './security-settings.ts'
export { neutralValue, asNative, variantOptionsFor, argumentVariantOptions, type NodeValue } from './node-values.ts'
export {
  CERT_REFERENCE_PREFIX,
  isCertificateReference,
  certificateKeyOf,
  type OpcUaCertificateStore,
} from './certificate-store.ts'
export { opcUaEventBrowsePath } from './event-fields.ts'
