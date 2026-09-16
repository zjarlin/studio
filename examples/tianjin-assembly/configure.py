"""通过聚合 HTTP API 配置天津点表示例；实际连接仅允许本机模拟端点。"""
import json
import os
import urllib.request
from pathlib import Path

ROOT = Path(__file__).parent
BASE = os.environ.get('IOT_API_URL', 'http://127.0.0.1:48159/admin-api')
STATE = Path(os.environ.get('IOT_SCENARIO_STATE', '/tmp/iot-tianjin-scenario.json'))
PORT_OFFSET = int(os.environ.get('IOT_SIMULATOR_PORT_OFFSET', '0'))


class Client:
    def __init__(self):
        self.token = ''
        login = self.call('/system/auth/login', {'username': os.environ['IOT_ADMIN_USER'], 'password': os.environ['IOT_ADMIN_PASSWORD'], 'tenantName': ''})
        self.token = login['accessToken']

    def call(self, path, data=None, method=None):
        request = urllib.request.Request(BASE + path, data=json.dumps(data).encode() if data is not None else None,
            headers={'Authorization': 'Bearer ' + self.token, 'Content-Type': 'application/json'}, method=method)
        with urllib.request.urlopen(request, timeout=60) as response:
            body = json.load(response)
        if body.get('code') != 0:
            raise RuntimeError(f'{path}: {body.get("code")} {body.get("msg")}')
        return body['data']


def document(title, properties, actions=None, events=None):
    return {'@context': 'https://www.w3.org/2022/wot/td/v1.1', '@type': 'tm:ThingModel', 'title': title,
        'properties': properties, 'actions': actions or {}, 'events': events or {}}


def definitions():
    source = json.loads((ROOT / 'source-points.json').read_text())
    lights = {'redLight', 'greenLight', 'yellowLight', 'cabinetRedLight', 'cabinetGreenLight', 'cabinetYellowLight',
        'allowOperation', 'prohibitedSignal', 'heartbeat', 'greenAlarm', 'greenFlash', 'restrictOperation', 'operationRestriction'}
    props = {'core': {}, 'light': {}, 'meter': {}}
    bindings, points = [], {'s7': {}, 'modbus-tcp': {}}
    for row in source:
        key = row['identifier']
        spec = json.loads(row['protocol_spec'])
        if spec.get('modbus'):
            name, instance = key.rsplit('-', 1)
            group, full = 'meter', f'meter.branch{instance}.{name}'
            address = f'holding-register:{spec["modbus"]["offset"] + 1}:REAL'
            title = row['name'].rsplit('-', 1)[0]
            unit = 'V' if name.startswith('U') else 'A' if name.startswith('I') else 'Hz' if name == 'F' else 'kWh' if name == 'E' else 'kW' if name.startswith('P') and name != 'PF' else 'kvar' if name.startswith('Q') else 'kVA' if name == 'S' else None
            value = 220.0 if name in ('UA','UB','UC') else 380.0 if name.startswith('U') else 42.0 if name.startswith('I') else 50.0 if name == 'F' else .95 if name == 'PF' else 1234.5 if name == 'E' else 8.5
            schema = {'type': 'number', 'title': title, 'readOnly': True, 'default': value}
            if unit: schema['unit'] = unit
            props[group][name] = schema
            protocol = 'modbus-tcp'
        else:
            protocol = 's7'
            group = 'light' if key in lights else 'core'
            full = f'light.main.{key}' if group == 'light' else key
            s7 = spec['s7']; kind = row['data_type']
            suffix = f'.{s7["bitOffset"]}' if kind == 'BOOL' else ''
            address = f'%{s7["area"]}{s7["byteOffset"]}{suffix}:{kind}'
            value = key in ('mainContactor', 'heatingState', 'fanOperation')
            if kind != 'BOOL': value = 0
            schema = {'type': 'boolean' if kind == 'BOOL' else 'integer', 'title': row['name'], 'default': value,
                'readOnly': row['access_mode'] == 'READ_ONLY', 'writeOnly': row['access_mode'] == 'WRITE_ONLY'}
            props[group][key] = schema
        binding = {'key': full, 'connectionId': 'draft:' + protocol}
        if not schema.get('writeOnly'): binding['readAddress'] = address
        if not schema.get('readOnly'): binding['writeAddress'] = address
        bindings.append(binding)
        # 同一地址的指令与反馈复用同一块真实模拟内存。
        if address not in points[protocol]:
            points[protocol][address] = {'identifier': full, 'address': address, 'value': value, 'writable': not schema.get('readOnly', False), 'name': schema['title'], 'description': schema.get('description', ''), 'dataType': address.rsplit(':', 1)[-1]}
        else:
            # 同址反馈与命令共用服务端权限；业务物模型仍分别约束读写。
            point = points[protocol][address]
            point['writable'] = point['writable'] or not schema.get('readOnly', False)
    roles = ['allowOperation','prohibitedSignal','greenAlarm','restrictOperation']
    recipes = {'enable': ([True,False,False,False],[1,2,3,0]), 'disable': ([False,True,False,False],[0,2,3,1]),
        'blinkGreenLight': ([True,False,True,False],[1,3,2,0]), 'enterRestriction': ([False,False,False,True],[0,1,2,3]),
        'lightsOff': ([False,False,False,False],[0,1,2,3])}
    titles = dict(zip(recipes, ['允许操作','禁止操作','预警并允许','限制操作','清除灯控请求']))
    actions = [{'key': 'light.main.' + key, 'steps': [{'kind': 'WRITE', 'propertyKey': 'light.main.' + roles[i], 'value': values[i]} for i in order]} for key, (values, order) in recipes.items()]
    models = {'core': document('天津高压釜本体', props['core'], events={'heatingStarted': {'title':'进入加热', 'data': {'type':'boolean'}}}),
        'light': document('PLC 三色灯与机箱灯', props['light'], {k: {'title':v} for k,v in titles.items()}),
        'meter': document('三相电表', props['meter']), 'gateway': document('电表采集网关', {})}
    return models, bindings, actions, {key:list(value.values()) for key,value in points.items()}


def ensure_simulators(client, points):
    catalog = client.call('/iot/simulator/runtime/protocols')
    rows = client.call('/iot/simulator/page?pageNo=1&pageSize=100')['list']
    specs = [
        ('s7', '天津高压釜与灯控 PLC', points['s7'], 19102),
        ('modbus-tcp', '天津三路电表', points['modbus-tcp'], 19502),
        ('s7-light', '三色灯 S7 演示', next(p for p in catalog if p['code']=='s7')['templates'][0]['points'], 19103),
    ]
    result = {}
    for key, name, configured_points, port in specs:
        protocol = 's7' if key=='s7-light' else key
        existing = next((r for r in rows if r['name']==name), None)
        record = existing or client.call('/iot/simulator/create', {'name':name,'description':'可编辑的独立协议模拟器'})
        identity = str(record['id']); suffix = '?id='+identity
        saved = client.call('/iot/simulator/runtime/configuration'+suffix)
        config = {'protocol':protocol,'host':'127.0.0.1','port':port + PORT_OFFSET,'unitId':1,'points':configured_points,'actions':[],'events':[]}
        # 已保存的用户配置由独立工作台继续维护，只初始化新实例。
        if saved['configuration'] is None:
            client.call('/iot/simulator/runtime/configuration'+suffix, {'expectedRevision':saved['revision'],'configuration':config}, 'PUT')
        status = client.call('/iot/simulator/runtime/start'+suffix, {})
        result[key] = {'id':identity,'connectionString':status['connectionString']}
    return result


def link_simulators(client, owners, kind, simulators):
    for identity in owners.values():
        view = client.call('/iot/'+kind.lower()+'/assembly?id='+str(identity))
        for connection in view['configuration']['connections']:
            simulator = simulators.get(connection['protocolCode'])
            if simulator:
                client.call('/iot/simulator/runtime/links', {'owner':{'kind':kind,'id':str(identity)},'connectionId':connection['id'],
                    'simulatorId':simulator['id'],'expectedRevision':view['revision']}, 'PUT')


def configure(client):
    models, bindings, actions, points = definitions()
    published = client.call('/iot/product/assembly/models')
    model_ids = {}
    for key, body in models.items():
        model_key = 'tianjin-example-' + key
        text = json.dumps(body, ensure_ascii=False)
        existing = next((m for m in published if m['key'] == model_key and {k:v for k,v in json.loads(m['document']).items() if k != 'id'} == body), None)
        model_ids[key] = (existing or client.call('/iot/product/assembly/models', {'key':model_key,'document':text}))['id']
    drivers = {d["code"]: d["driverId"] for d in client.call("/iot/product/assembly/capabilities")["drivers"]}
    products = {}
    for name, code, core, selected in [('天津 16 米高压釜','TJ-AUTOCLAVE-16','core',['s7','modbus-tcp']), ('天津三路电表采集网关','TJ-POWER-GATEWAY','gateway',['modbus-tcp'])]:
        existing = client.call('/iot/product/list-by-condition', {'productKey': code})
        product = existing[0] if existing else client.call('/iot/product/create', {'name':name,'productKey':code,'state':0})
        pid = str(product['id']); path = '/iot/product/assembly?id=' + pid
        view = client.call(path)
        components = [{'key':'meter','instanceKey':'branch'+str(i),'title':f'电表支路 {i}','modelId':model_ids['meter']} for i in range(1,4)]
        if core == 'core': components.insert(0, {'key':'light','instanceKey':'main','title':'三色灯与机箱灯','modelId':model_ids['light']})
        connections = [{'id':'draft:'+protocol,'name':'PLC 控制与反馈' if protocol=='s7' else '三路电表网关','driverId':drivers[protocol],'protocolCode':protocol,
            'connectionString':f's7:cotp://127.0.0.1:{19102 + PORT_OFFSET}?remote-rack=0&remote-slot=1&controller-type=S7_1200' if protocol=='s7' else f'modbus-tcp:tcp://127.0.0.1:{19502 + PORT_OFFSET}?default-unit-identifier=1',
            'intervalMillis':2000,'timeoutMillis':5000} for protocol in selected]
        config = {'expectedRevision':view['revision'],'modelId':model_ids[core],'components':components,'connections':connections,
            'properties':[p for p in bindings if p['connectionId'].removeprefix('draft:') in selected],
            'actions':actions if core=='core' else [], 'events':[{'key':'heatingStarted','condition':{'propertyKey':'heatingState','operator':'EQUAL','value':True}}] if core=='core' else [],'enabled':False}
        view = client.call(path, config, 'PUT'); products[core] = pid
    simulators = ensure_simulators(client, points)
    link_simulators(client, products, 'PRODUCT', simulators)
    devices = {}
    for core, title in [('core','天津 16 米高压釜（模拟）'),('gateway','天津三路电表（模拟）')]:
        key = 'TJ-SIM-'+core.upper()
        rows = client.call('/iot/device/list-by-condition', {'deviceKey':key})
        device = rows[0] if rows else client.call('/iot/device/create', {'name':title,'deviceKey':key,'status':1})
        did = str(device['id']); path = '/iot/device/assembly?id='+did
        current = client.call(path)
        view = client.call('/iot/device/assembly/apply-product?id='+did, {'productId':products[core],'expectedRevision':current['revision']})
        config = view['configuration']; config['enabled']=True
        client.call(path, config, 'PUT'); devices[core]=did
    link_simulators(client, devices, 'DEVICE', simulators)
    state = {'products':products,'devices':devices,'simulators':simulators,'readablePoints':sum('readAddress' in p for p in bindings),'points':points}
    for core, name in [('core', '高压釜'), ('gateway', '电表')]:
        for kind in ['product', 'device']:
            catalog = client.call(f'/iot/{kind}-category/simple-list')
            category = next((row for row in catalog if row['name'] == name), None)
            if category is None:
                category = client.call(f'/iot/{kind}-category/create', {'name':name, 'nodeType':kind.upper()+'_CATEGORY'})
            identity = products[core] if kind == 'product' else devices[core]
            change = {'categoryId':category['id']} if kind == 'product' else {'categoryIds':[category['id']]}
            client.call(f'/iot/{kind}/update', {'id':identity, **change}, 'PUT')
    STATE.write_text(json.dumps(state, ensure_ascii=False, indent=2)); STATE.chmod(0o600)
    print(json.dumps({k:v for k,v in state.items() if k!='points'},ensure_ascii=False))
    return state


if __name__ == '__main__':
    configure(Client())
