"""验收真实协议读写、周期入库、事件、幂等和断线恢复。仅操作配置脚本创建的模拟设备。"""
import json
import time
import uuid
from configure import Client, STATE


def eventually(check, description, seconds=40):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        result = check()
        if result:
            return result
        time.sleep(.5)
    raise AssertionError(description)


def verify(client, state):
    did = state['devices']['core']
    simulator = '/iot/simulator/runtime'
    sq = '?id=' + state['simulators']['s7']['id']
    device = '/iot/device/assembly'
    dq = '?id=' + did
    view = client.call(device + dq)
    assert all('://127.0.0.1:' in c['connectionString'] for c in view['configuration']['connections'])
    revision = view['revision']
    required = {p['key'] for p in view['configuration']['properties'] if p.get('readAddress')}
    def latest():
        rows = client.call(device + '/latest' + dq)
        values = {row['sample']['key']: row['sample'] for row in rows}
        assert len(rows) == len(values), '移除装配后不能残留同名最新值'
        return values
    values = eventually(lambda: (v if required <= v.keys() and all(v[k]['quality']=='OK' for k in required) else None) if (v:=latest()) else None, '全部 82 个点位应成功入库')
    assert len(required)==82
    for branch in range(1,4):
        assert abs(values[f'meter.branch{branch}.UA']['value']-220)<.01
        assert abs(values[f'meter.branch{branch}.IA']['value']-42)<.01
    print('PASS: S7 + Modbus TCP，82 个可读点及三个独立电表实例入库', flush=True)

    client.call(simulator + '/values' + sq, {'light.main.greenLight':False})
    eventually(lambda: latest()['light.main.greenLight']['value'] is False, '初始化灯态反馈')
    command = {'requestKey':uuid.uuid4().hex,'expectedRevision':revision,'key':'light.main.enable'}
    first = client.call(device + '/invoke' + dq, command)
    repeat = client.call(device + '/invoke' + dq, command)
    assert first['state']=='SUCCEEDED' and first['id']==repeat['id']
    eventually(lambda: latest()['light.main.allowOperation']['value'] is True, '指令写入 M0.0 后应读回 true')
    assert latest()['light.main.greenLight']['value'] is False
    client.call(simulator + '/values' + sq, {'light.main.greenLight':True, 'light.main.cabinetGreenLight':True,'heatingState':False})
    eventually(lambda: latest()['heatingState']['value'] is False, '加热反馈下降沿')
    before = client.call(device + '/events' + dq)
    cursor = before[-1]['id'] if before else '0'
    client.call(simulator + '/values' + sq, {'heatingState':True})
    events = eventually(lambda: client.call(device + '/events' + dq + '&after=' + cursor), '加热反馈上升沿应触发新事件')
    assert any(event['key']=='heatingStarted' for event in events)
    print('PASS: 组合动作、M/Q 反馈分离、幂等请求及条件事件', flush=True)

    for path, body in [('/write', {'key':'light.main.redLight','value':True}),('/invoke',{'key':'light.main.enable'})]:
        try:
            response = client.call(device+path+dq, {'requestKey':uuid.uuid4().hex,'expectedRevision':'stale',**body})
        except RuntimeError:
            pass
        else:
            assert response['state']!='SUCCEEDED', '陈旧配置不能执行'
    pid = state['products']['core']
    for kind, body in [('device', {'id':did, 'productId':pid}), ('product', {'id':pid, 'deviceIds':[]})]:
        try:
            client.call('/iot/'+kind+'/update', body, 'PUT')
        except RuntimeError as error:
            assert '400' in str(error) and '产品归属' in str(error)
        else:
            raise AssertionError('普通 CRUD 不得修改装配归属')
    first_page=client.call(device+'/history-page'+dq+'&pageNo=1&pageSize=10')
    second_page=client.call(device+'/history-page'+dq+'&pageNo=2&pageSize=10')
    assert first_page['total']>=82 and len(first_page['list'])==10 and len(second_page['list'])==10
    # 使用固定截止时间排除验收时持续采集造成的分页窗口移动。
    end=first_page['list'][0]['sampledAt']
    import urllib.parse
    suffix='&to='+urllib.parse.quote(end)+'&pageSize=10'
    a=client.call(device+'/history-page'+dq+suffix+'&pageNo=1')['list']
    b=client.call(device+'/history-page'+dq+suffix+'&pageNo=2')['list']
    assert not ({row['id'] for row in a}&{row['id'] for row in b})
    print('PASS: 历史分页无重复、陈旧配置拒绝执行', flush=True)

    gq = '?id=' + state['simulators']['modbus-tcp']['id']
    client.call(simulator+'/stop'+gq,{})
    try:
        broken=eventually(lambda: (s if s['quality']!='OK' else None) if (s:=latest().get('meter.branch1.IA')) else None, '模拟断线后质量应变坏',60)
        assert broken['value'] is None, broken
        assert latest()['mainContactor']['quality']=='OK'
        print('PASS: 电表断线标记坏质量，不写假零；S7 连接继续采集', flush=True)
    finally:
        client.call(simulator+'/start'+gq,{})
    eventually(lambda: all(v.get(k,{}).get('quality')=='OK' for k in required) if (v:=latest()) else False,'重新连接后全部点恢复',60)
    for key in state['devices'].values():
        eventually(lambda: all(s['state']=='RUNNING' for s in client.call(device+'/status?id='+key)), '每个设备的连接应恢复', 60)
    print('PASS: 自动重连恢复，两个设备的三个采集连接均运行', flush=True)
    return {'deviceId':did,'readablePoints':len(required),'historyRows':first_page['total'],'operationId':first['id'],'checks':6}


def run():
    client = Client()
    state = json.loads(STATE.read_text())
    originals = {}
    for protocol in ('s7', 'modbus-tcp'):
        identity = state['simulators'][protocol]['id']
        status = client.call('/iot/simulator/runtime/status?id=' + identity)
        assert status['state'] == 'RUNNING', '请先启动示例模拟器'
        originals[identity] = status['values']
    try:
        return verify(client, state)
    finally:
        errors = []
        for identity, values in originals.items():
            try:
                client.call('/iot/simulator/runtime/start?id=' + identity, {})
                client.call('/iot/simulator/runtime/values?id=' + identity, values)
            except Exception as error:
                errors.append(str(error))
        if errors:
            raise RuntimeError('恢复模拟器失败：' + '; '.join(errors))


if __name__=='__main__':
    print(json.dumps(run(),ensure_ascii=False))
