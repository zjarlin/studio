"""协议命名后仍按示例用途复用现有配置。"""
import unittest
from configure import ensure_simulators


class ProfilesTest(unittest.TestCase):
    def test_existing_profiles_keep_their_endpoint_and_do_not_duplicate(self):
        names = ['天津高压釜与灯控 PLC', '天津三路电表', '三色灯 S7 演示']

        class Existing:
            def call(self, path, data=None, method=None):
                if path.endswith('/protocols'):
                    return [{'code': 's7', 'templates': [{'points': []}]}]
                if '/page?' in path:
                    return {'list': [{'id': index, 'name': '协议 模拟器', 'description': name+'；说明'} for index, name in enumerate(names, 1)]}
                if '/configuration?' in path:
                    return {'revision': '3', 'configuration': {'host': 'kept'}}
                if '/start?' in path:
                    return {'connectionString': 'endpoint-'+path.split('=')[1]}
                raise AssertionError('不应写入已有配置或创建重复实例：'+path)

        result = ensure_simulators(Existing(), {'s7': [], 'modbus-tcp': []})
        self.assertEqual(result['s7']['connectionString'], 'endpoint-1')
        self.assertEqual(result['modbus-tcp']['id'], '2')
        self.assertEqual(result['s7-light']['connectionString'], 'endpoint-3')
