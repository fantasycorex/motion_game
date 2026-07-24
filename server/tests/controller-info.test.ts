import type { NetworkInterfaceInfo } from 'node:os';
import { describe, expect, it } from 'vitest';
import { selectControllerAddresses } from '../src/app.js';

function ipv4(address: string): NetworkInterfaceInfo {
  return {
    address,
    netmask: '255.255.255.0',
    family: 'IPv4',
    mac: '00:00:00:00:00:00',
    internal: false,
    cidr: `${address}/24`,
  };
}

describe('controller address selection', () => {
  it('prefers reachable physical LAN over virtual adapters', () => {
    expect(selectControllerAddresses({
      'vEthernet (Default Switch)': [ipv4('172.27.144.1')],
      'Wi-Fi': [ipv4('10.230.131.208')],
    })).toEqual(['10.230.131.208']);
  });

  it('keeps virtual address as fallback when no physical adapter exists', () => {
    expect(selectControllerAddresses({
      'vEthernet (Default Switch)': [ipv4('172.27.144.1')],
    })).toEqual(['172.27.144.1']);
  });
});
