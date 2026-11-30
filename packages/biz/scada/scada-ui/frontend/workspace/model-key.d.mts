/** 设备「发布 WoT 模型」的标识派生；实现在 model-key.mjs。 */

/** 模型文档标题 → 模型标识；文档坏了或标题转写不出字母数字时返回空串。 */
export declare function modelKeyOfDocument(text: unknown): string

/** 文档里的标题原文；不是合法 JSON 对象时返回空串。 */
export declare function modelTitleOfDocument(text: unknown): string
