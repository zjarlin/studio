"""验证源点表共址权限与业务物模型边界，避免模拟器错误拒绝有效命令。"""
import unittest

from configure import definitions


class DefinitionTest(unittest.TestCase):
    def test_commands_can_write_shared_feedback_addresses(self):
        models, bindings, _, points = definitions()
        memory = {p['address']: p for p in points['s7']}
        by_key = {p['key']: p for p in bindings}
        for command, feedback in [('greenAlarm', 'greenFlash'), ('restrictOperation', 'operationRestriction')]:
            write_address = by_key['light.main.' + command]['writeAddress']
            self.assertEqual(by_key['light.main.' + feedback]['readAddress'], write_address)
            self.assertTrue(memory[write_address]['writable'])
            self.assertTrue(models['light']['properties'][feedback]['readOnly'])
            self.assertFalse(models['light']['properties'][command]['readOnly'])


if __name__ == '__main__':
    unittest.main()
