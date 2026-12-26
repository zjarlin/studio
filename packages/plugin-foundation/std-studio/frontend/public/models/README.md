# 页面助手 3DGS 模型

- `depth-anything-v2-small-q4f16.onnx`：Depth Anything V2 Small（4-bit 量化 ONNX），
  来源 <https://huggingface.co/onnx-community/depth-anything-v2-small>，Apache-2.0。
  仅用于页面助手的单图深度估计 → 2.5D 高斯溅射演示，不是多视角 3DGS 训练模型。
- `../ort/`：ONNX Runtime Web 的 `ort-wasm-simd-threaded.wasm` 与 `.mjs`，
  来源 `onnxruntime-web` npm 包，MIT。

替换模型时保持文件名或同步修改
`frontend/components/page-agent/splat/depth.ts` 里的 `DEPTH_MODEL_URL`。

- `u2netp.onnx`：U2Netp 显著图/前景分割模型（4.4 MiB），来源
  <https://github.com/danielgatis/rembg/releases/tag/v0.0.0>，Apache-2.0。
  页面助手生成 3DGS 前先用它抠出主体，背景 alpha=0 不进入高斯点云。
