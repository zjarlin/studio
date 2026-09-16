"""Point value validation shared by server adapters; no wire protocol implementation."""

import math


def scalar(value):
    if not isinstance(value, (bool, int, float, str)):
        raise ValueError("模拟值须为数字、布尔值、字符串或它们的数组")
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError("模拟值必须为有限数值")
    if isinstance(value, str) and len(value) > 4096:
        raise ValueError("模拟字符串不能超过 4096 个字符")
    return value


def elements(value, count=1):
    values = value if isinstance(value, list) else [value]
    if len(values) != count or not 1 <= count <= 500:
        raise ValueError(f"模拟值数量须与地址一致：{count}")
    return [scalar(item) for item in values]


def numeric(value, kind):
    scalar(value)
    if kind == "BOOL":
        if not isinstance(value, bool):
            raise ValueError("BOOL 点位须使用 true 或 false")
    elif kind in ("REAL", "LREAL"):
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError("浮点点位须使用数字")
        value = float(value)
    elif kind not in ("STRING", "WSTRING", "CHAR", "WCHAR"):
        if isinstance(value, bool) or not isinstance(value, int):
            raise ValueError("整数点位须使用整数")
    elif not isinstance(value, str):
        raise ValueError("字符串点位须使用字符串")
    return value
