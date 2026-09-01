package site.addzero.starter.curllog

import java.nio.charset.StandardCharsets

internal object Utf8Text {
    fun split(content: String, maxBytes: Int): List<String> {
        require(maxBytes >= MAX_UTF8_CODE_POINT_BYTES) {
            "UTF-8 分片字节上限不能小于 $MAX_UTF8_CODE_POINT_BYTES"
        }
        if (content.isEmpty()) {
            return listOf("")
        }

        val chunks = mutableListOf<String>()
        val currentChunk = StringBuilder()
        var currentBytes = 0
        var offset = 0
        while (offset < content.length) {
            val codePoint = content.codePointAt(offset)
            val characterCount = Character.charCount(codePoint)
            val text = content.substring(offset, offset + characterCount)
            val textBytes = text.toByteArray(StandardCharsets.UTF_8).size
            if (currentChunk.isNotEmpty() && currentBytes + textBytes > maxBytes) {
                chunks += currentChunk.toString()
                currentChunk.clear()
                currentBytes = 0
            }
            currentChunk.append(text)
            currentBytes += textBytes
            offset += characterCount
        }
        if (currentChunk.isNotEmpty()) {
            chunks += currentChunk.toString()
        }
        return chunks
    }

    private const val MAX_UTF8_CODE_POINT_BYTES = 4
}
