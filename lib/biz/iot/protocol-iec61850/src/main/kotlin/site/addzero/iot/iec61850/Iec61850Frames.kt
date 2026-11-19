package site.addzero.iot.iec61850

import site.addzero.iot.iec61850.Iec61850Ber.encodeLength
import site.addzero.iot.iec61850.Iec61850Ber.encodeUnsigned
import site.addzero.iot.iec61850.Iec61850Ber.tlv
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.charset.StandardCharsets

/**
 * IEC 61850 客户端侧帧构造与解析。
 *
 * 请求方向：COTP CR → 会话 CONNECT（用户数据里带表示层 CP → ACSE AARQ → MMS Initiate-Request）
 * → 之后每条 MMS 服务都用 会话 DATA SPDU + 表示层 fully-encoded-data(selector=3) 包裹。
 * 响应方向逐层剥离，最终得到 MMS PDU。
 */
internal object Iec61850Frames {
    const val COTP_VERSION = 0x03
    const val COTP_CR = 0xE0
    const val COTP_CC = 0xD0
    const val COTP_DR = 0x80
    const val COTP_DT = 0xF0
    const val SESSION_CONNECT = 0x0D
    const val SESSION_ACCEPT = 0x0E
    const val SESSION_DATA = 0x01
    const val SESSION_FINISH = 0x09
    const val PRESENTATION_CP = 0x31
    const val ACSE_AARQ = 0x60
    const val ACSE_AARE = 0x61
    /** MMS 的表示上下文 id，客户端在 CP 里声明 ACSE=1、MMS=3。 */
    const val MMS_CONTEXT_ID = 3
    const val ACSE_CONTEXT_ID = 1
    private val APP_CONTEXT_NAME_MMS = byteArrayOf(0x28, 0xCA.toByte(), 0x22, 0x02, 0x03)
    private val TRANSFER_SYNTAX = byteArrayOf(0x51, 0x01)

    /** TPKT 封装：版本 3 + 保留 0 + 大端长度（含 4 字节头）。 */
    fun tpkt(payload: ByteArray): ByteArray {
        val out = ByteArray(4 + payload.size)
        out[0] = COTP_VERSION.toByte()
        out[1] = 0
        out[2] = ((payload.size + 4) shr 8).toByte()
        out[3] = ((payload.size + 4) and 0xff).toByte()
        payload.copyInto(out, 4)
        return out
    }

    /** COTP 连接请求：源引用固定，参数带 TPDU 大小与被叫 TSAP。 */
    fun cotpConnectRequest(sourceReference: Int, calledTsap: ByteArray = byteArrayOf(0x00, 0x01)): ByteArray {
        val body = ByteArrayOutputStream()
        body.write(0xE0)
        body.write(byteArrayOf(0x00, 0x00))                        // 目标引用（DST-REF）
        body.write(byteArrayOf((sourceReference shr 8).toByte(), sourceReference.toByte()))  // 源引用（SRC-REF）
        body.write(0x00)                                            // 类别 0
        body.write(byteArrayOf(0xC0.toByte(), 0x01, 0x0D))          // TPDU 长度 2^13
        body.write(byteArrayOf(0xC2.toByte(), 0x02, 0x00, 0x01))    // 源 TSAP
        body.write(byteArrayOf(0xC1.toByte(), calledTsap.size.toByte()) + calledTsap)  // 目标 TSAP
        val content = body.toByteArray()
        return tpkt(byteArrayOf(content.size.toByte()) + content)
    }

    /** COTP 数据帧：LI(1) + PDU 类型(1) + TPDU-NR/EOT(1) + 载荷。 */
    fun cotpData(payload: ByteArray): ByteArray = tpkt(byteArrayOf(0x02, COTP_DT.toByte(), 0x80.toByte()) + payload)

    /** 会话 CONNECT：参数含 Accept Item、会话要求、选择子与用户数据。 */
    fun sessionConnect(sessionSelector: Int, userData: ByteArray): ByteArray {
        val params = ByteArrayOutputStream()
        params.write(tlv(0x05, byteArrayOf(0x13, 0x01, 0x00, 0x16, 0x01, 0x02)))
        params.write(tlv(0x14, byteArrayOf(0x00, 0x02)))
        params.write(tlv(0x33, byteArrayOf((sessionSelector shr 8).toByte(), sessionSelector.toByte())))
        params.write(tlv(0x34, byteArrayOf((sessionSelector shr 8).toByte(), sessionSelector.toByte())))
        params.write(byteArrayOf(0xC1.toByte(), userData.size.toByte()) + userData)
        val content = params.toByteArray()
        return byteArrayOf(SESSION_CONNECT.toByte(), content.size.toByte()) + content
    }

    /** 会话数据 SPDU：01 00 01 00 之后是用户数据。 */
    fun sessionData(payload: ByteArray): ByteArray =
        byteArrayOf(SESSION_DATA.toByte(), 0x00, 0x01, 0x00) + payload

    /**
     * 表示层 CP：ACSE 与 MMS 两个上下文，**CP 自己的用户数据（0x61）承载 ACSE AARQ**。
     *
     * 会话 CONNECT 的用户数据（0xC1）直接是这段 CP，形成
     * Session → Presentation → ACSE 的嵌套关系；服务端按同样层次解析。
     */
    fun presentationConnect(aarq: ByteArray): ByteArray {
        val contexts = tlv(0xA4,
            tlv(0x30, tlv(0x02, byteArrayOf(ACSE_CONTEXT_ID.toByte())) + tlv(0x06, APP_CONTEXT_NAME_MMS)) +
                tlv(0x30, tlv(0x02, byteArrayOf(MMS_CONTEXT_ID.toByte())) + tlv(0x06, APP_CONTEXT_NAME_MMS)))
        val normalMode = tlv(0x81, byteArrayOf(0x00, 0x01)) + tlv(0x82, byteArrayOf(0x00, 0x01)) + contexts
        // 用户数据：fully-encoded-data，selector=ACSE，内容为 AARQ。
        val userData = tlv(ACSE_AARE, tlv(0x30, tlv(0x02, byteArrayOf(ACSE_CONTEXT_ID.toByte())) + tlv(0xA0, aarq)))
        val body = tlv(0xA0, byteArrayOf(0x80.toByte(), 0x01, 0x01)) + tlv(0xA2, normalMode) + userData
        return tlv(PRESENTATION_CP, body)
    }

    /** 表示层 fully-encoded-data：已建立会话后承载 MMS PDU。 */
    fun presentationData(mms: ByteArray, contextId: Int = MMS_CONTEXT_ID): ByteArray =
        tlv(ACSE_AARE, tlv(0x30, tlv(0x02, byteArrayOf(contextId.toByte())) + tlv(0xA0, mms)))

    /** ACSE AARQ：携带应用上下文、表示上下文协商与用户信息（MMS Initiate-Request）。 */
    fun acseAarq(initiateRequest: ByteArray): ByteArray {
        val body = tlv(0xA1, tlv(0x06, APP_CONTEXT_NAME_MMS)) +
            tlv(0xA2, tlv(0x06, APP_CONTEXT_NAME_MMS)) +
            tlv(0xA3, tlv(0xA1, tlv(0x06, APP_CONTEXT_NAME_MMS))) +
            tlv(0xBE, tlv(0x28, tlv(0x02, byteArrayOf(0x00, 0x01)) + tlv(0xA0, initiateRequest)))
        return tlv(ACSE_AARQ, body)
    }

    /** MMS Initiate-Request：声明本端能力，0xA8 承载。 */
    fun initiateRequest(): ByteArray {
        val detail = tlv(0x80, encodeUnsigned(1)) +
            tlv(0x81, byteArrayOf(0x0B, 0x00) + ByteArray(11)) +
            tlv(0x82, byteArrayOf(0x0B, 0x00) + ByteArray(11))
        val body = tlv(0x80, encodeUnsigned(65000)) + tlv(0x81, encodeUnsigned(5)) +
            tlv(0x82, encodeUnsigned(5)) + tlv(0x83, encodeUnsigned(5)) + tlv(0xA4, detail)
        return tlv(0xA8, body)
    }

    /** MMS confirmed-request：invokeID + 服务体。 */
    fun confirmedRequest(invokeId: Int, serviceTag: Int, serviceBody: ByteArray): ByteArray =
        tlv(0xA0, tlv(0x02, encodeUnsigned(invokeId)) + tlv(serviceTag, serviceBody))

    /** GetNameList-Request：请求 domain 级对象名列表。 */
    fun getNameListRequest(): ByteArray =
        tlv(0xA1, tlv(0xA0, tlv(0x80, byteArrayOf(0x00))) + tlv(0x81, byteArrayOf(0x00)))

    /** Read-Request：按 domain + item 读取变量。 */
    fun readRequest(domain: String, item: String): ByteArray {
        val objectName = tlv(0xA1, tlv(0x1A, domain.toByteArray(StandardCharsets.US_ASCII)) +
            tlv(0x1A, item.toByteArray(StandardCharsets.US_ASCII)))
        val variableListName = tlv(0xA0, objectName)
        return tlv(0xA0, variableListName)
    }

    /** 解析后的 COTP 帧。 */
    internal data class CotpFrame(val pduType: Int, val payload: ByteArray)

    fun parseCotp(frame: ByteArray): CotpFrame? {
        if (frame.size < 6 || frame[0].toInt() != COTP_VERSION) return null
        // TPKT 长度字段含 4 字节头，因此等于整帧字节数。
        val length = ((frame[2].toInt() and 0xff) shl 8) or (frame[3].toInt() and 0xff)
        if (length < 6 || length > frame.size) return null
        val cotpLength = frame[4].toInt() and 0xff
        val pduType = frame[5].toInt() and 0xff
        // LI 计的是它自己之后的字节数，所以载荷从 4 + 1 + LI 开始。
        val start = 4 + 1 + cotpLength
        val end = length
        if (start > end) return null
        return CotpFrame(pduType, frame.copyOfRange(start, end))
    }

    /** 从会话 ACCEPT 的表示层 CPA 里取出 MMS Initiate-Response。 */
    fun extractInitiateResponse(sessionPayload: ByteArray): ByteArray? {
        if (sessionPayload.isEmpty() || sessionPayload[0].toInt() != SESSION_ACCEPT) return null
        val params = sessionPayload.copyOfRange(2, minOf(2 + (sessionPayload[1].toInt() and 0xff), sessionPayload.size))
        val userData = findSessionParameter(params, 0xC1) ?: return null
        return extractAcseUserData(userData)
    }

    /**
     * 会话层参数用**单字节长度前缀**（ISO 8327），不是 BER 长度。
     * 参数体超过 127 字节时首字节最高位为 1，若按 BER 解析会被误判为长形式长度。
     */
    private fun findSessionParameter(params: ByteArray, code: Int): ByteArray? {
        var offset = 0
        while (offset + 2 <= params.size) {
            val tag = params[offset].toInt() and 0xff
            val length = params[offset + 1].toInt() and 0xff
            val start = offset + 2
            val end = start + length
            if (end > params.size) return null
            if (tag == code) return params.copyOfRange(start, end)
            offset = end
        }
        return null
    }

    /** 从表示层 CPA 里取出 ACSE AARE，再取出其用户信息里的 MMS PDU。 */
    fun extractAcseUserData(presentation: ByteArray): ByteArray? {
        val cp = Iec61850Ber.readTlv(presentation, 0) ?: return null
        if (cp.first != PRESENTATION_CP) return null
        val normalMode = Iec61850Ber.find(cp.second, 0xA2) ?: return null
        val fullyEncoded = Iec61850Ber.find(normalMode, 0x61) ?: return null
        val dataSet = Iec61850Ber.readTlv(fullyEncoded, 0) ?: return null
        val aarePayload = Iec61850Ber.find(dataSet.second, 0xA0) ?: return null
        val aare = Iec61850Ber.readTlv(aarePayload, 0) ?: return null
        if (aare.first != ACSE_AARE) return null
        val userInfo = Iec61850Ber.find(aare.second, 0xBE) ?: return null
        val association = Iec61850Ber.readTlv(userInfo, 0) ?: return null
        return Iec61850Ber.find(association.second, 0xA0)
    }

    /** 从已建立会话的响应里剥离会话数据头与表示层，得到 MMS PDU。 */
    fun extractMms(sessionPayload: ByteArray): ByteArray? {
        if (sessionPayload.isEmpty()) return null
        val body = when (sessionPayload[0].toInt() and 0xff) {
            SESSION_DATA -> if (sessionPayload.size >= 4 && sessionPayload[1].toInt() == 0x00) sessionPayload.copyOfRange(4, sessionPayload.size) else sessionPayload.copyOfRange(2, sessionPayload.size)
            SESSION_ACCEPT -> sessionPayload.copyOfRange(2, minOf(2 + (sessionPayload[1].toInt() and 0xff), sessionPayload.size))
            else -> sessionPayload
        }
        if (body.isEmpty()) return null
        // 表示层 fully-encoded-data(0x61) 里是单 ASN.1 类型(0xA0)。
        if ((body[0].toInt() and 0xff) == ACSE_AARE) {
            val outer = Iec61850Ber.readTlv(body, 0) ?: return null
            val dataSet = Iec61850Ber.readTlv(outer.second, 0) ?: return null
            return Iec61850Ber.find(dataSet.second, 0xA0)
        }
        return body
    }

    /** 解析 confirmed-response，返回 (invokeID, 服务体)。 */
    fun parseConfirmedResponse(mms: ByteArray): Pair<Int, ByteArray>? {
        val outer = Iec61850Ber.readTlv(mms, 0) ?: return null
        if (outer.first != 0xA1) return null
        var offset = 0
        var invokeId = -1
        var service: ByteArray? = null
        while (offset < outer.second.size) {
            val item = Iec61850Ber.readTlv(outer.second, offset) ?: break
            if (item.first == 0x02) {
                invokeId = item.second.fold(0) { acc, b -> (acc shl 8) or (b.toInt() and 0xff) }
            } else {
                service = item.second
            }
            offset = item.third
        }
        return if (invokeId < 0 || service == null) null else invokeId to service
    }

    /** 从 Read-Response 的 listOfAccessResult 里解码第一个值。 */
    fun decodeFirstAccessResult(readResponse: ByteArray): Any? {
        val list = Iec61850Ber.find(readResponse, 0xA1) ?: return null
        val first = Iec61850Ber.readTlv(list, 0) ?: return null
        return decodeMmsValue(first.first, first.second)
    }

    /** 解码单个 MMS 数据值；未知类型返回 null，由调用方判为坏质量。 */
    fun decodeMmsValue(tag: Int, body: ByteArray): Any? = when (tag) {
        0x83 -> (body.firstOrNull()?.toInt() ?: 0) != 0
        0x85 -> body.fold(0L) { acc, b -> (acc shl 8) or (b.toLong() and 0xff) }.let { raw ->
            val bits = body.size * 8
            if (body.isNotEmpty() && body[0].toInt() and 0x80 != 0 && bits > 0) raw - (1L shl bits) else raw
        }
        0x86 -> body.fold(0L) { acc, b -> (acc shl 8) or (b.toLong() and 0xff) }
        0x87 -> decodeFloatingPoint(body)
        0x8A -> String(body, StandardCharsets.US_ASCII)
        else -> null
    }

    /** MMS floating-point：1 字节指数宽度 + IEEE 754 单精度/双精度。 */
    private fun decodeFloatingPoint(body: ByteArray): Double? {
        if (body.size < 5) return null
        val width = body.size - 1
        val buffer = ByteBuffer.wrap(body, 1, width).order(ByteOrder.BIG_ENDIAN)
        val value = when (width) {
            4 -> buffer.float.toDouble()
            8 -> buffer.double
            else -> return null
        }
        return if (value.isFinite()) value else null
    }
}
