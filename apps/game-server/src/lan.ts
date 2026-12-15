import { networkInterfaces } from 'node:os';

/** 排除 VPN、虛擬機、Docker 等虛擬介面（規格書 §16.5） */
const VIRTUAL_NAME =
  /(docker|veth|br-|vethernet|vmnet|vbox|virtualbox|utun|tun|tap|tailscale|zerotier|wg|hyper-v|loopback)/i;

export interface LanAddress {
  interfaceName: string;
  address: string;
}

export function listLanAddresses(interfaces = networkInterfaces()): LanAddress[] {
  const out: LanAddress[] = [];
  for (const [interfaceName, addrs] of Object.entries(interfaces)) {
    if (!addrs || VIRTUAL_NAME.test(interfaceName)) continue;
    for (const a of addrs) {
      if (a.family === 'IPv4' && !a.internal) out.push({ interfaceName, address: a.address });
    }
  }
  return out;
}
