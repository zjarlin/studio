"""通过公开 API 验收全部已安装协议的模拟、定时采集和 PostgreSQL 历史。"""
import argparse
import copy
import json
import math
import os
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote, urlparse

from configure import BASE, Client, document


def eventually(read, predicate, description, seconds=60):
    deadline = time.monotonic() + seconds
    last = None
    while time.monotonic() < deadline:
        last = read()
        if predicate(last):
            return last
        time.sleep(.5)
    raise AssertionError(f'{description}；最后结果：{last}')


def schema(value):
    if isinstance(value, bool):
        return 'boolean'
    if isinstance(value, (int, float)):
        return 'number'
    if isinstance(value, str):
        return 'string'
    raise AssertionError(f'未覆盖的模板值类型：{type(value).__name__}')


def changed(value):
    if isinstance(value, bool):
        return not value
    if isinstance(value, (int, float)):
        return value + 7
    return value + '-已更新'


def same(actual, expected):
    if isinstance(expected, bool):
        return actual is expected
    if isinstance(expected, (int, float)):
        return isinstance(actual, (int, float)) and not isinstance(actual, bool) and math.isclose(actual, expected, abs_tol=.0001)
    return actual == expected


def engineering(value):
    return value * 2 + 1 if schema(value) == 'number' else value


def samples_match(rows, values):
    samples = {row['sample']['key']: row['sample'] for row in rows}
    return len(samples) == len(rows) == len(values) and all(
        key in samples and samples[key]['quality'] == 'OK'
        and same(samples[key]['rawValue'], value)
        and same(samples[key]['value'], engineering(value))
        for key, value in values.items()
    )


def points_for(protocol):
    points = copy.deepcopy(protocol['templates'][0]['points'])
    extras = {
        's7': [
            ('counter', 'DB1.DBW0', -12, 'INT', True),
            ('temperature', 'DB1.DBD4', 23.5, 'REAL', True),
        ],
        'opcua': [
            ('counter', 'ns=2;s=Counter', 17, 'UInt16', True),
            ('diagnostic', 'ns=2;s=Diagnostic', '就绪', 'String', False),
        ],
    }
    for key, address, value, kind, writable in extras.get(protocol['code'], []):
        points.append({'identifier': key, 'address': address, 'value': value, 'dataType': kind,
                       'writable': writable, 'name': key, 'description': '协议采集 E2E 验证'})
    return points


def publish_model(client, protocol, points):
    body = document('协议采集验收 ' + protocol, {
        p['identifier']: {'title': p['name'], 'description': p['description'],
                          'type': schema(p['value']), 'readOnly': not p['writable']}
        for p in points
    })
    key = 'protocol-collection-e2e-' + protocol
    existing = next((m for m in client.call('/iot/device/assembly/models')
                     if m['key'] == key and {k: v for k, v in json.loads(m['document']).items() if k != 'id'} == body), None)
    return (existing or client.call('/iot/device/assembly/models', {
        'key': key, 'document': json.dumps(body, ensure_ascii=False),
    }))['id']


def verify_protocol(client, protocol, driver, transport):
    code = protocol['code']
    points = points_for(protocol)
    model = publish_model(client, code, points)
    simulator_id, product_id, device_id = None, None, None
    checks = []
    try:
        simulator = client.call('/iot/simulator/create', {'name': 'E2E ' + code, 'description': '临时协议采集验收'})
        simulator_id = str(simulator['id'])
        sq = '?id=' + simulator_id
        runtime = '/iot/simulator/runtime'
        saved = client.call(runtime + '/configuration' + sq, {'expectedRevision': '0', 'configuration': {
            'protocol': code, 'transport': transport, 'host': '127.0.0.1', 'port': 0, 'unitId': 1,
            'points': points, 'actions': [], 'events': [],
            **({'mqtt': {'publishIntervalMillis': 0, 'qos': 1, 'retained': True}} if code == 'mqtt' else {}),
        }}, 'PUT')
        points = saved['configuration']['points']
        running = client.call(runtime + '/start' + sq, {})
        assert running['state'] == 'RUNNING'
        assert (':serial:///' in running['connectionString']) if transport == 'serial' else ('://127.0.0.1:' in running['connectionString'])
        assert client.call('/iot/simulator/get' + sq)['name'] == protocol['name'] + ' 模拟器'
        # 固定首次分配的端口，断线恢复不能悄悄换成另一个端点。
        client.call(runtime + '/stop' + sq, {})
        configuration = saved['configuration']
        if transport != 'serial':
            configuration['port'] = urlparse(running['connectionString'].split(':', 1)[1]).port
        client.call(runtime + '/configuration' + sq, {'expectedRevision': saved['revision'], 'configuration': configuration}, 'PUT')
        restarted = client.call(runtime + '/start' + sq, {})
        assert restarted['connectionString'] == running['connectionString']

        device = client.call('/iot/device/create', {'name': 'E2E ' + code,
                             'deviceKey': 'E2E-' + uuid.uuid4().hex, 'status': 1})
        device_id = str(device['id'])
        dq = '?id=' + device_id
        assembly = '/iot/device/assembly'
        product = client.call('/iot/product/create', {'name': 'E2E ' + code,
                              'productKey': 'E2E-' + uuid.uuid4().hex, 'state': 0})
        product_id = str(product['id'])
        product_path = '/iot/product/assembly?id=' + product_id
        current = client.call(product_path)
        client.call(product_path, {
            'expectedRevision': current['revision'], 'modelId': model, 'enabled': False,
            'connections': [{'id': 'draft:test', 'name': '协议采集验收', 'driverId': driver,
                             'protocolCode': code, 'connectionString': running['connectionString'],
                             'intervalMillis': 1000, 'timeoutMillis': 3000}],
            'properties': [{'key': p['identifier'], 'connectionId': 'draft:test', 'readAddress': p['address'],
                            **({'writeAddress': p.get('writeAddress') or p['address']} if p['writable'] else {}),
                            **({'scale': 2, 'offset': 1} if schema(p['value']) == 'number' else {})} for p in points],
        }, 'PUT')
        current = client.call(assembly + dq)
        copied = client.call(assembly + '/apply-product' + dq, {
            'productId': product_id, 'expectedRevision': current['revision'],
        })
        configuration = copied['configuration']
        configuration['enabled'] = True
        view = client.call(assembly + dq, configuration, 'PUT')
        values = {p['identifier']: p['value'] for p in points}
        latest = lambda: client.call(assembly + '/latest' + dq)
        if code == 'mqtt':
            eventually(latest, lambda rows: len(rows) == len(values) and all(r['sample']['quality'] == 'RETAINED' and r['sample']['value'] is None for r in rows), 'MQTT 保留消息不冒充实时值')
            client.call(runtime + '/values' + sq, values)
            checks.append('保留消息无源时间，等待真实上报后才产生有效数据')
        eventually(latest, lambda rows: samples_match(rows, values), code + ' 初始值自动入库')
        checks.append('初始值、类型、原始值与缩放后值自动入库')

        values = {key: changed(value) for key, value in values.items()}
        client.call(runtime + '/values' + sq, values)
        eventually(latest, lambda rows: samples_match(rows, values), code + ' 服务端变化自动入库')
        checks.append('服务端改值后定时采集更新')

        for point in points:
            if not point['writable']:
                continue
            key = point['identifier']
            value = changed(values[key])
            command = {'requestKey': uuid.uuid4().hex, 'expectedRevision': view['revision'],
                       'key': key, 'value': engineering(value)}
            result = client.call(assembly + '/write' + dq, command)
            assert result['state'] == ('PUBLISHED' if code == 'mqtt' else 'SUCCEEDED'), (code, key, result)
            repeat = client.call(assembly + '/write' + dq, command)
            assert repeat['id'] == result['id'] and repeat['state'] == result['state']
            values[key] = value
        eventually(lambda: client.call(runtime + '/status' + sq)['values'],
                   lambda snapshot: all(same(snapshot[k], v) for k, v in values.items()), code + ' 指令反馈到达')
        eventually(latest, lambda rows: samples_match(rows, values), code + ' 客户端写回自动入库')
        checks.append('设备客户端写入、幂等、服务端回读及再次入库')

        readonly = next(p for p in points if not p['writable'])
        rejected = client.call(assembly + '/write' + dq, {'requestKey': uuid.uuid4().hex,
            'expectedRevision': view['revision'], 'key': readonly['identifier'],
            'value': engineering(changed(values[readonly['identifier']]))})
        assert rejected['state'] != 'SUCCEEDED', rejected
        assert same(client.call(runtime + '/status' + sq)['values'][readonly['identifier']], values[readonly['identifier']])
        checks.append('只读点拒写且保留原值')

        burst = []
        if code == 'mqtt':
            key = next(p['identifier'] for p in points if schema(p['value']) == 'number')
            burst = [(key, 1000 + n) for n in range(20)]
            for _, value in burst:
                client.call(runtime + '/values' + sq, {key: value})
            values[key] = burst[-1][1]
            eventually(latest, lambda rows: samples_match(rows, values), 'MQTT 突发消息末值到达')
            eventually(latest, lambda rows: len(rows) == len(values) and all(r['sample']['quality'] == 'STALE' and r['sample']['value'] is None for r in rows), 'MQTT Broker 在线但设备无新消息时数据过期', seconds=20)
            assert client.call(runtime + '/status' + sq)['state'] == 'RUNNING'
            client.call(runtime + '/values' + sq, values)
            eventually(latest, lambda rows: samples_match(rows, values), 'MQTT 新消息恢复有效值')
            checks.append('Broker 保持在线时仍检测 STALE，收到新数据恢复')

        client.call(runtime + '/stop' + sq, {})
        try:
            broken = eventually(latest, lambda rows: len(rows) == len(values) and all(
                r['sample']['quality'] != 'OK' and r['sample']['value'] is None for r in rows), code + ' 断线质量入库')
            assert all(r['sample']['error'] for r in broken), broken
        finally:
            restored = client.call(runtime + '/start' + sq, {})
            assert restored['connectionString'] == running['connectionString']
        initial = {p['identifier']: p['value'] for p in points}
        if code == 'mqtt':
            eventually(latest, lambda rows: len(rows) == len(initial) and all(r['sample']['quality'] == 'RETAINED' for r in rows), 'MQTT 重连建立订阅')
            client.call(runtime + '/values' + sq, initial)
        eventually(latest, lambda rows: samples_match(rows, initial), code + ' 自动重连恢复')
        checks.append('断线坏质量、非假零和同地址自动重连')

        end = quote(datetime.now(timezone.utc).isoformat())
        history_path = assembly + '/history-page' + dq + '&to=' + end + '&pageSize=100'
        first = client.call(history_path + '&pageNo=1')
        history = list(first['list'])
        for page in range(2, math.ceil(int(first['total']) / 100) + 1):
            history.extend(client.call(history_path + '&pageNo=' + str(page))['list'])
        assert len(history) == int(first['total']) == len({r['id'] for r in history})
        for key, value in values.items():
            assert any(r['sample']['key'] == key and r['sample']['quality'] == 'OK'
                       and same(r['sample']['value'], engineering(value)) for r in history), (code, key, '写入历史缺失')
            assert any(r['sample']['key'] == key and r['sample']['quality'] != 'OK'
                       and r['sample']['value'] is None for r in history), (code, key, '断线历史缺失')
        for key, value in burst:
            assert any(r['sample']['key'] == key and r['sample']['quality'] == 'OK' and same(r['sample']['rawValue'], value) for r in history), ('MQTT 突发消息未入库', value)
        if burst:
            checks.append('20 条突发消息逐条持久化，未被定时采集覆盖')
        statuses = client.call(assembly + '/status' + dq)
        assert statuses and all(s['state'] == 'RUNNING' for s in statuses), statuses
        checks.append('PostgreSQL 历史值、坏质量记录与固定窗口分页')
        result = {'protocol': code, 'transport': transport, 'driverId': driver, 'deviceId': device_id, 'nodeId': view['nodeId'], 'simulatorId': simulator_id,
                  'points': len(points), 'historyRows': len(history), 'checks': checks, 'passed': True}
        print(json.dumps(result, ensure_ascii=False), flush=True)
        return result
    finally:
        # 即使验收失败，也停掉新增采集与服务器；独立执行清理，保留每一个失败。
        errors = []
        cleanup = []
        if device_id:
            cleanup.extend([('/iot/device/assembly/stop?id=' + device_id, {}, 'POST'),
                            ('/iot/device/delete?id=' + device_id, None, 'DELETE')])
        if product_id:
            cleanup.append(('/iot/product/delete?id=' + product_id, None, 'DELETE'))
        if simulator_id:
            cleanup.extend([('/iot/simulator/runtime/stop?id=' + simulator_id, {}, 'POST'),
                            ('/iot/simulator/delete?id=' + simulator_id, None, 'DELETE')])
        for path, data, method in cleanup:
            try:
                client.call(path, data, method)
            except Exception as error:
                errors.append(f'{path}: {error}')
        if errors:
            raise RuntimeError('清理失败：' + '; '.join(errors))


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--protocol', help='只验证一个已安装协议；默认全部')
    parser.add_argument('--transport', help='仅验证指定传输方式；默认协议的全部模拟传输')
    parser.add_argument('--report', default='/tmp/iot-protocol-collection-e2e.json')
    args = parser.parse_args()
    if not os.environ.get('IOT_API_URL'):
        parser.error('请显式设置隔离测试宿主的 IOT_API_URL')
    assert urlparse(BASE).hostname in ('localhost', '127.0.0.1'), '验收只允许本机测试服务'
    client = Client()
    protocols = client.call('/iot/simulator/runtime/protocols')
    drivers = client.call('/iot/device/assembly/capabilities')['drivers']
    selected = [p for p in protocols if not args.protocol or p['code'] == args.protocol]
    assert selected and all(any(d['code'] == p['code'] for d in drivers) for p in selected), '模拟协议必须有真实客户端驱动'
    report = {'api': BASE, 'startedAt': datetime.now(timezone.utc).isoformat(), 'protocols': []}
    destination = Path(args.report)
    try:
        cases = [(p, d, t) for p in selected for d in drivers if d['code'] == p['code']
                 for t in p['transports'] if t in d['transports'] and (not args.transport or t == args.transport)]
        assert cases, '没有与筛选条件匹配的模拟服务和真实客户端'
        report['matrix'] = [{'protocol': p['code'], 'transport': t, 'driverId': d['driverId']} for p, d, t in cases]
        for protocol, driver, transport in cases:
            report['protocols'].append(verify_protocol(client, protocol, driver['driverId'], transport))
        report['passed'] = True
    finally:
        report['finishedAt'] = datetime.now(timezone.utc).isoformat()
        destination.write_text(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    run()
