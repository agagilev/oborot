"""Проверка разбора сети Windows (адаптеры, имя Wi-Fi, профиль) на образце — без Windows.

Запуск из папки проекта: python tools/net_check.py
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hub_emulator import parse_windows_net

# так выглядит ответ PowerShell на ноутбуке с Wi-Fi, WSL и Radmin VPN (русская Windows)
SAMPLE = {
 "a": [
  {
   "Name": "Беспроводная сеть",
   "InterfaceDescription": "Intel(R) Wi-Fi 6 AX201 160MHz",
   "Status": "Up",
   "Virtual": False,
   "PhysicalMediaType": "Native 802.11",
   "ifIndex": 12
  },
  {
   "Name": "vEthernet (WSL)",
   "InterfaceDescription": "Hyper-V Virtual Ethernet Adapter",
   "Status": "Up",
   "Virtual": True,
   "PhysicalMediaType": "Unspecified",
   "ifIndex": 40
  },
  {
   "Name": "Ethernet",
   "InterfaceDescription": "Realtek PCIe GbE Family Controller",
   "Status": "Disconnected",
   "Virtual": False,
   "PhysicalMediaType": "802.3",
   "ifIndex": 7
  },
  {
   "Name": "Radmin VPN",
   "InterfaceDescription": "Famatech Radmin VPN Ethernet Adapter",
   "Status": "Up",
   "Virtual": False,
   "PhysicalMediaType": "802.3",
   "ifIndex": 22
  }
 ],
 "ip": [
  {
   "InterfaceAlias": "vEthernet (WSL)",
   "InterfaceIndex": 40,
   "IPAddress": "172.24.112.1"
  },
  {
   "InterfaceAlias": "Беспроводная сеть",
   "InterfaceIndex": 12,
   "IPAddress": "192.168.0.28"
  },
  {
   "InterfaceAlias": "Ethernet",
   "InterfaceIndex": 7,
   "IPAddress": "169.254.10.2"
  },
  {
   "InterfaceAlias": "Radmin VPN",
   "InterfaceIndex": 22,
   "IPAddress": "26.12.5.9"
  },
  {
   "InterfaceAlias": "Loopback Pseudo-Interface 1",
   "InterfaceIndex": 1,
   "IPAddress": "127.0.0.1"
  }
 ],
 "p": {
  "InterfaceAlias": "Беспроводная сеть",
  "InterfaceIndex": 12,
  "Name": "NETGEAR 4",
  "Cat": "Public"
 },
 "w": "\nНа этой системе есть 1 интерфейс:\n\n    Имя                    : Беспроводная сеть\n    Описание               : Intel(R) Wi-Fi 6 AX201 160MHz\n    Состояние              : подключено\n    SSID                   : NETGEAR\n    BSSID                  : a0:63:91:00:11:22\n    Тип сети               : Инфраструктура\n"
}

fails = []


def ok(c, m):
    print(('  ✓ ' if c else '  ✗ ') + m)
    if not c:
        fails.append(m)


ifs, ssid = parse_windows_net(json.dumps(SAMPLE, ensure_ascii=False))
ok(ssid == 'NETGEAR', 'имя Wi-Fi берётся из netsh (SSID), а не из имени профиля Windows «NETGEAR 4»')
ok([x['ip'] for x in ifs] == ['192.168.0.28', '172.24.112.1', '26.12.5.9'], 'адреса: Wi-Fi первым; 127.x, 169.254.x и отключённый кабель отброшены')
ok(ifs[0]['wifi'] and not ifs[0]['virtual'] and ifs[0]['category'] == 'Public', 'Wi-Fi распознан, профиль «Общедоступная»')
ok(ifs[1]['virtual'] and ifs[2]['virtual'], 'WSL (Hyper-V) и Radmin VPN — виртуальные')
one = dict(SAMPLE); one['a'] = SAMPLE['a'][0]; one['ip'] = SAMPLE['ip'][1]
ifs1, _ = parse_windows_net(one)
ok(len(ifs1) == 1 and ifs1[0]['ip'] == '192.168.0.28', 'одиночный объект вместо списка (ConvertTo-Json при одном адаптере) тоже разбирается')
ok(parse_windows_net({}) == ([], ''), 'пустой ответ — без ошибок')
print('ИТОГ:', 'всё в порядке' if not fails else f'ошибок {len(fails)}')
sys.exit(1 if fails else 0)
