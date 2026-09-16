"""通过 Snap7 官方资源回调实施内存访问权限，不实现协议报文。"""

from ctypes import CFUNCTYPE, POINTER, Structure, c_int, c_void_p, c_uint8
from threading import RLock


class Tag(Structure):
    _pack_ = 1
    _fields_ = [(name, c_int) for name in ("area", "block", "start", "size", "word_len")]


class MemoryAccess:
    def __init__(self, server, areas, occupied, writable):
        self.areas, self.occupied, self.writable = areas, occupied, writable
        self.lock = RLock()
        callback_type = CFUNCTYPE(c_int, c_void_p, c_int, c_int, POINTER(Tag), c_void_p)
        self.callback = callback_type(self.transfer)
        function = server._lib.Srv_SetRWAreaCallback
        function.argtypes = [c_void_p, callback_type, c_void_p]
        function.restype = c_int
        if function(server._s7_server, self.callback, None):
            raise RuntimeError("无法安装 Snap7 内存访问回调")

    def transfer(self, user, sender, operation, tag_pointer, data):
        try:
            tag = tag_pointer.contents
            area = {0x81: 0, 0x82: 1, 0x83: 2, 0x84: 5}.get(tag.area)
            key = (area, tag.block if area == 5 else 0)
            memory = self.areas.get(key)
            if memory is None:
                return 1
            bits = tag.word_len == 1
            width = {1: 1, 2: 1, 3: 1, 4: 2, 5: 2, 6: 4, 7: 4, 8: 4}.get(tag.word_len)
            if width is None or tag.size < 1:
                return 1
            start = tag.start if bits else tag.start * 8
            count = tag.size if bits else tag.size * width * 8
            requested = {(key, index) for index in range(start, start + count)}
            # PLC 客户端可能合并连续点读取；允许读区内空隙，写入仍按位授权。
            if start < 0 or start + count > len(memory) * 8:
                return 1
            if operation == 1 and not requested.issubset(self.writable):
                return 1
            buffer = (c_uint8 * (tag.size if bits else tag.size * width)).from_address(data)
            with self.lock:
                if bits:
                    for index in range(tag.size):
                        byte, bit = divmod(start + index, 8)
                        if operation == 1:
                            memory[byte] = (memory[byte] & ~(1 << bit)) | ((int(bool(buffer[index]))) << bit)
                        else:
                            # Snap7 会按原位偏移提取结果；回调必须返回内存字节，不能提前右移。
                            buffer[index] = memory[byte]
                elif operation == 1:
                    memory[tag.start:tag.start + len(buffer)] = bytes(buffer)
                else:
                    buffer[:] = memory[tag.start:tag.start + len(buffer)]
            return 0
        except Exception:
            # 异常不能跨越 C 回调边界，返回协议操作失败。
            return 1
