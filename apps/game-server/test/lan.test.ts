import { describe, expect, it } from 'vitest';
import type { NetworkInterfaceInfo } from 'node:os';
import { listLanAddresses } from '../src/lan.ts';

const v4 = (address: string, internal = false) =>
  ({
    address,
    family: 'IPv4',
    internal,
    netmask: '255.255.255.0',
    mac: '',
    cidr: null,
  }) as NetworkInterfaceInfo;

describe('區網 IP 偵測', () => {
  it('排除 loopback 與虛擬網卡', () => {
    const result = listLanAddresses({
      lo: [v4('127.0.0.1', true)],
      'Wi-Fi': [v4('192.168.1.23')],
      docker0: [v4('172.17.0.1')],
      'vEthernet (WSL)': [v4('172.20.0.1')],
    });
    expect(result).toEqual([{ interfaceName: 'Wi-Fi', address: '192.168.1.23' }]);
  });
});
