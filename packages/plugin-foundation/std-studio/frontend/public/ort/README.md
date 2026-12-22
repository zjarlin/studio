# ONNX Runtime Web 运行时

由 `node_modules/onnxruntime-web/dist/` 复制：

- `ort-wasm-simd-threaded.wasm`
- `ort-wasm-simd-threaded.mjs`

页面助手的深度 Worker 通过同源 `/ort/` 加载，避免第三方 CDN 的 CORS 与版本漂移。
升级 `onnxruntime-web` 后重新复制这两个文件。
