/**
 * 邮件三张表的**本包私有描述符**与写响应形状。
 *
 * ## 只有三列是本包要用的
 *
 * `POST /system/mail-template/send-mail` 的 Kotlin 实现（`MailApplicationServiceImpl`
 * 的 `createTestMailLog`）做四件事：按 `code` 查模板、取模板的账号、渲染标题与正文、
 * 往 `system_mail_log` 插一行。所以本包只需要：
 *
 * | 表 | 用到的列 |
 * | --- | --- |
 * | `system_mail_template` | `id` / `code` / `account_id` / `title` / `content` |
 * | `system_mail_account` | `id` / `mail` |
 * | `system_mail_log` | 20 列全要（插一行就得给全 NOT NULL 的那两列 + 其余可空列） |
 *
 * ## 为什么三张表都不在 `SYSTEM_ENTITIES` 里
 *
 * `@zjarlin/entity-model` 的 `SYSTEM_ENTITIES` 是 22 张「系统域静态实体」，邮件三张
 * **不在里面**（`system_mail_*` 至今没有实体声明，Kotlin 侧是 `generated/entity`
 * 由低代码生成器产出的）。所以本包必须自己 `registerDescriptors()`，不能像
 * `system-sms` 那样指望装配层已经登记过。
 *
 * ## 三处「无列可声明」的事实（`information_schema` 实测）
 *
 * 1. **`system_mail_template` / `system_mail_log` 都没有 `tenant_id`、没有 `deleted`**。
 *    所以本层的读没有租户判据、也没有逻辑删除判据 —— 照抄，不要「顺手补一个」。
 * 2. **`params` 是 `jsonb`**，但描述符只有 `varchar` 能原样交出文本（`simple-json` 会在
 *    写入前 `JSON.stringify`，把已经是文本的值变成带引号的字符串）。声明 `varchar`
 *    之后：读回来是 JSON **原文**（PG 的 `jsonb` 经 `pg` 交回已 parse 的对象，所以
 *    读侧两种形状都收），写进去也是原文。
 * 3. **时间列声明 `varchar`**：描述符类型表没有时间类型，写侧交
 *    `yyyy-MM-dd HH:mm:ss` 文本，PG 按列类型隐式转换。
 *
 * ## 名字带 `Mail` 前缀而不是 `ContractMail*`
 *
 * `@zjarlin/system-contract-crud` 给这两张表登记的是 `ContractMailTemplate` /
 * `ContractMailLog`（契约子集）。`descriptorOfModelNamed()` 的查找顺序是「先运行期、
 * 后静态」，同名会互相盖 —— 所以这里用 `MailTemplateRecord` / `MailAccountRecord` /
 * `MailLogRecord`，三份互不干扰。
 */
import { registerDescriptors, type ModelDescriptor } from '@zjarlin/tgm-ext/backend'

/**
 * `system_mail_template`（14 列）里本包要的 5 列。
 *
 * `status` / `name` / `nickname` / `remark` / `create_time` / `update_time` /
 * `updater` / `creator` / `params` 本包不读 —— **不声明**就不会进投影，
 * 也就不会因为别人家的列改名而连带 500。
 */
export const MailTemplateRecord: ModelDescriptor = {
  name: 'MailTemplateRecord',
  tableName: 'system_mail_template',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    code: { type: 'varchar', name: 'code', nullable: true },
    accountId: { type: 'bigint', name: 'account_id', nullable: true },
    title: { type: 'varchar', name: 'title', nullable: true },
    content: { type: 'varchar', name: 'content', nullable: true },
  },
}

/**
 * `system_mail_account`（13 列）里本包要的 2 列。
 *
 * 只需要 `mail`（写进 `from_mail` 那一列）。`password` 之类的密钥列一个字都不声明 ——
 * 声明了就会进 `select` 的列清单，而投影没有「只取不读」这一说。
 */
export const MailAccountRecord: ModelDescriptor = {
  name: 'MailAccountRecord',
  tableName: 'system_mail_account',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    mail: { type: 'varchar', name: 'mail', nullable: true },
  },
}

/**
 * `system_mail_log`（20 列）—— **全要**，因为要插一行。
 *
 * 两个 NOT NULL 列是 `id` 与 `create_time`（实测 `information_schema`），其余 18 列
 * 全可空。可空位在这里显式标出来：写侧 `undefined` 是「这次不动这一列」，`null` 是
 * 「写 NULL」—— 两者的区分是本仓既有纪律（见 `tgm-ext` 的 `save/one.ts` 文件头），
 * 而本条端点要写的是**显式 null**（`send_exception = null`、`cc_mails = '[]'`）。
 */
export const MailLogRecord: ModelDescriptor = {
  name: 'MailLogRecord',
  tableName: 'system_mail_log',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    createTime: { type: 'varchar', name: 'create_time' },
    updateTime: { type: 'varchar', name: 'update_time', nullable: true },
    updater: { type: 'bigint', name: 'updater', nullable: true },
    creator: { type: 'bigint', name: 'creator', nullable: true },
    userId: { type: 'bigint', name: 'user_id', nullable: true },
    userType: { type: 'integer', name: 'user_type', nullable: true },
    toMails: { type: 'varchar', name: 'to_mails', nullable: true },
    ccMails: { type: 'varchar', name: 'cc_mails', nullable: true },
    bccMails: { type: 'varchar', name: 'bcc_mails', nullable: true },
    accountId: { type: 'bigint', name: 'account_id', nullable: true },
    fromMail: { type: 'varchar', name: 'from_mail', nullable: true },
    templateId: { type: 'bigint', name: 'template_id', nullable: true },
    sendStatus: { type: 'integer', name: 'send_status', nullable: true },
    sendTime: { type: 'varchar', name: 'send_time', nullable: true },
    sendMessageId: { type: 'varchar', name: 'send_message_id', nullable: true },
    sendException: { type: 'varchar', name: 'send_exception', nullable: true },
    content: { type: 'varchar', name: 'content', nullable: true },
    params: { type: 'varchar', name: 'params', nullable: true },
    title: { type: 'varchar', name: 'title', nullable: true },
  },
}

registerDescriptors([MailTemplateRecord, MailAccountRecord, MailLogRecord])

/**
 * `POST /system/mail-template/send-mail` 的响应：新日志的 **id 十进制字符串**。
 *
 * Kotlin 的方法返回 `Long`，而平台对 `Long` 的序列化是十进制字符串（19 位雪花号
 * 越过 2^53 只能用字符串）。实测响应是 `{"code":0,"msg":"","data":"2127…"}` ——
 * `data` 是**裸字符串**，不是对象。
 */
export type MailLogId = string
