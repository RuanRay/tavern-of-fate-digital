import { get } from 'node:http';
import { networkInterfaces } from 'node:os';
import type { LanCandidate } from '@tavern/protocol';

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

/** 私有網段（RFC 1918）：手機在同一個 Wi-Fi 時通常是這些位址 */
const isPrivate = (ip: string) =>
  /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);

/** 大廳的網卡候選（§16.5）：私有網段標為推薦並排在前面 */
export function lanCandidates(interfaces = networkInterfaces()): LanCandidate[] {
  return listLanAddresses(interfaces)
    .map((a) => ({ ...a, recommended: isPrivate(a.address) }))
    .sort((a, b) => Number(b.recommended) - Number(a.recommended));
}

export const SELF_CHECK_PATH = '/__selfcheck';

/** 從各候選 IP 連回自己（只連本機網卡，不對外）；任一成功即通過 */
export async function selfCheck(
  candidates: LanCandidate[],
  port: number,
  timeoutMs = 2000,
): Promise<{ ok: boolean; reason?: string }> {
  if (candidates.length === 0)
    return { ok: false, reason: '找不到區網 IP，請確認電腦已連上 Wi-Fi' };
  const probe = (address: string) =>
    new Promise<boolean>((resolve) => {
      const req = get({ host: address, port, path: SELF_CHECK_PATH, timeout: timeoutMs }, (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      });
      req.on('timeout', () => req.destroy());
      req.on('error', () => resolve(false));
    });
  const results = await Promise.all(candidates.map((c) => probe(c.address)));
  if (results.some(Boolean)) return { ok: true };
  return {
    ok: false,
    reason: `無法從區網 IP（${candidates.map((c) => c.address).join('、')}）連回伺服器，可能是防火牆擋住連入或路由器開啟了 AP 隔離。請在 Windows 防火牆允許「私人網路」，或改用 Cloudflare Tunnel。`,
  };
}
