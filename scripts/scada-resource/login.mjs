#!/usr/bin/env node
/**
 * 用邮箱 + 密码换取 tool.savehmi.com 会话。
 *
 * 站点把「新设备」当风控点：密码对了但设备没登记过，会 403 `code:"newdevice"` +
 * `ticket`，且 ticket 绑在登录响应下发的 `hmi_did` Cookie 上。流程是：
 *
 *   1) SAVEHMI_EMAIL=… SAVEHMI_PASSWORD=… node login.mjs
 *      密码登录 → 403 newdevice → 保留 hmi_did，ticket 落状态文件，自动发一条设备短信
 *   2) SAVEHMI_SMS_CODE=123456 node login.mjs
 *      用同一个 jar（含 hmi_did）+ ticket + 验证码换会话
 *
 * 已登记过的设备第 1 步就直接成功并写 jar。
 *
 * 环境变量：SAVEHMI_EMAIL / SAVEHMI_PASSWORD / SAVEHMI_SMS_CODE
 *          SAVEHMI_COOKIE_FILE（默认 /tmp/savehmi.cookie）
 *          SAVEHMI_STATE_FILE（默认 /tmp/savehmi.login.json，存 jar + ticket）
 */
import fs from 'node:fs'
import crypto from 'node:crypto'
import { call, readJar, writeJar, readState, writeState, COOKIE_FILE, STATE_FILE } from './session.mjs'

const die = (m) => { console.error(`错误：${m}`); process.exit(1) }

/** 设备指纹：站点只当字符串比较，形状 `v1d.<22 hex>`，必须跨步骤一致。 */
function fingerprint(state) {
  if (state.fp) return state.fp
  const hex = [...crypto.getRandomValues(new Uint8Array(11))].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `v1d.${hex}`
}

async function selfCheck(jar) {
  const { res, jar: next } = await call('/api/account/me', { jar })
  const data = await res.json().catch(() => ({}))
  console.log(`自检 /api/account/me → ${res.status} ${data?.account?.email ?? data?.error ?? ''}`)
  writeJar(next)
  return res.ok
}

async function verify() {
  const state = readState()
  const jar = readJar()
  if (!state.ticket) die(`状态文件 ${STATE_FILE} 里没有 ticket，先跑一次密码登录`)
  if (!jar.hmi_did) die('jar 里缺少 hmi_did：短信 ticket 绑它，重跑密码登录')

  const { res, jar: next } = await call('/api/account/device/verify', {
    jar,
    method: 'POST',
    payload: { ticket: state.ticket, code: process.env.SAVEHMI_SMS_CODE, fp: state.fp },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    console.error(`验证失败 ${res.status}：${JSON.stringify(data).slice(0, 200)}`)
    if (data.code === 'badsms' || data.code === 'noticket') console.error('验证码不对或已过期；重跑密码登录可再发一条')
    process.exit(1)
  }
  writeJar(next)
  fs.rmSync(STATE_FILE, { force: true })
  console.log(`新设备验证通过，jar 写入 ${COOKIE_FILE}（${Object.keys(next).join(', ')}）`)
  if (!await selfCheck(next)) process.exit(1)
}

async function login() {
  const email = process.env.SAVEHMI_EMAIL
  const password = process.env.SAVEHMI_PASSWORD
  if (!email || !password) die('需要 SAVEHMI_EMAIL 与 SAVEHMI_PASSWORD')

  const state = readState()
  const fp = fingerprint(state)
  const { res, jar } = await call('/api/account/login', { jar: readJar(), method: 'POST', payload: { email, password, fp } })
  const data = await res.json().catch(() => ({}))

  if (res.ok) {
    writeJar(jar)
    fs.rmSync(STATE_FILE, { force: true })
    console.log(`登录成功，jar 写入 ${COOKIE_FILE}（${Object.keys(jar).join(', ')}）`)
    if (!await selfCheck(jar)) process.exit(1)
    return
  }

  if (data.code !== 'newdevice') die(`登录失败 ${res.status}：${JSON.stringify(data).slice(0, 300)}`)

  // 新设备：hmi_did 必须留着，ticket 绑它。
  writeJar(jar)
  writeState({ fp, ticket: data.ticket, phone: data.phone, kind: data.kind, device: data.device, at: new Date().toISOString() })
  console.log(`新设备 ${data.device ?? ''}（${data.phone ?? ''}），ticket 与 hmi_did 已存`)

  if (process.env.SAVEHMI_NO_SMS === '1') { console.log('跳过发短信（SAVEHMI_NO_SMS=1）'); return }
  const sms = await call('/api/account/sms', { jar, method: 'POST', payload: { purpose: 'device', ticket: data.ticket } })
  const smsBody = await sms.res.text()
  writeJar(sms.jar)
  console.log(`设备短信 → ${sms.res.status} ${smsBody.slice(0, 120)}`)
  console.log('下一步：SAVEHMI_SMS_CODE=<验证码> 重跑本脚本')
}

if (process.env.SAVEHMI_SMS_CODE) await verify()
else await login()
