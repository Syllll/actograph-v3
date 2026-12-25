import { BlockList, isIP } from 'node:net';

const blocked = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
  // Teredo, ORCHID et autres usages réservés.
  ['2001::', 23],
  ['2001:db8::', 32],
  // 6to4 : contient une adresse IPv4 quelconque, privée comprise.
  ['2002::', 16],
  ['3fff::', 20],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv6');
}
const globalUnicast = new BlockList();
globalUnicast.addSubnet('2000::', 3, 'ipv6');

/**
 * Adresse joignable sur l'Internet public. En IPv6, seule la plage attribuée
 * est admise : tout le reste (`::1`, `fc00::/7`, `fe80::/10`, IPv4 déguisée en
 * `::ffff:…` ou `64:ff9b::…`) est refusé sans avoir à l'énumérer.
 */
export function isPublicAddress(address: string): boolean {
  if (address.includes('%')) return false;
  switch (isIP(address)) {
    case 4:
      return !blocked.check(address, 'ipv4');
    case 6:
      return (
        globalUnicast.check(address, 'ipv6') && !blocked.check(address, 'ipv6')
      );
    default:
      return false;
  }
}

/**
 * Clé d'un compteur par adresse. Un abonné IPv6 dispose d'un /64 entier : le
 * compter par adresse ne le limiterait pas.
 */
export function addressKey(address: string | undefined): string {
  if (!address) return 'unknown';
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return mapped[1];
  if (isIP(address) !== 6) return address;
  const [head, tail] = address.split('%')[0].toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  if (tail !== undefined) {
    // Une fin en IPv4 (`::1.2.3.4`) occupe deux groupes.
    const right = tail ? tail.split(':') : [];
    const size = right.length + (tail.includes('.') ? 1 : 0);
    while (left.length < 8 - size) left.push('0');
    left.push(...right);
  }
  const groups = left
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16));
  return groups.join(':') + '::/64';
}
