import { describe, expect, it } from 'vitest';

import {
  UrlGuardError,
  assertSafeOutboundUrl,
  assertSafeResolvedIps,
  isBlockedResolvedIp,
  isSafeOutboundUrl,
  resolveAndValidateHost,
  type AddressLookup,
} from './url-guard';

const ALLOWED = [
  'https://api.example.com',
  'https://api.example.com/v1/things',
  'https://api.example.com:8443/v1',
  'https://sub.domain.co.ke/hooks/abc',
  'https://1.1.1.1/dns-query',
  'https://[2606:4700::6810:85e5]/',
];

const BLOCKED: Array<[string, string]> = [
  ['http://api.example.com', 'scheme'],
  ['ftp://api.example.com', 'scheme'],
  ['https://user:pass@api.example.com', 'credentials'],
  ['https://api.example.com:22', 'port'],
  ['https://api.example.com:3306', 'port'],
  ['https://localhost/admin', 'private'],
  ['https://app.localhost/admin', 'private'],
  ['http://127.0.0.1/', 'scheme'], // caught by scheme first
  ['https://127.0.0.1/', 'private'],
  ['https://127.0.0.1:8443/', 'private'],
  ['https://10.0.0.8/internal', 'private'],
  ['https://192.168.1.1/router', 'private'],
  ['https://172.16.0.1/', 'private'],
  ['https://172.31.255.255/', 'private'],
  ['https://169.254.169.254/latest/meta-data/', 'private'],
  ['https://100.64.0.1/', 'private'],
  ['https://198.18.0.1/', 'private'],
  ['https://0.0.0.0/', 'private'],
  ['https://224.0.0.1/', 'private'],
  ['https://255.255.255.255/', 'private'],
  ['https://[::1]/', 'private'],
  ['https://[::]/', 'private'],
  ['https://[fe80::1]/', 'private'],
  ['https://[fc00::1]/', 'private'],
  ['https://[fd12:3456::1]/', 'private'],
  ['https://[ff02::1]/', 'private'],
  ['https://[::ffff:127.0.0.1]/', 'private'],
  ['https://[::ffff:10.0.0.1]/', 'private'],
  ['https://printer.local/health', 'private'],
  ['https://db.internal/query', 'private'],
  ['https://files.lan/', 'private'],
  ['https://intranet/', 'hostname'],
  ['not a url', 'invalid'],
  ['', 'invalid'],
];

describe('assertSafeOutboundUrl', () => {
  it.each(ALLOWED)('accepts %s', (raw) => {
    const url = assertSafeOutboundUrl(raw);
    expect(url.protocol).toBe('https:');
  });

  it.each(BLOCKED)('rejects %s (%s)', (raw, code) => {
    try {
      assertSafeOutboundUrl(raw);
      throw new Error(`expected ${raw} to be rejected`);
    } catch (err) {
      expect(err).toBeInstanceOf(UrlGuardError);
      expect((err as UrlGuardError).code).toBe(code);
    }
  });

  it('rejects over-long URLs', () => {
    const long = `https://example.com/${'a'.repeat(3000)}`;
    expect(() => assertSafeOutboundUrl(long)).toThrow(UrlGuardError);
  });

  it('isSafeOutboundUrl mirrors the throwing variant', () => {
    expect(isSafeOutboundUrl('https://api.example.com')).toBe(true);
    expect(isSafeOutboundUrl('https://127.0.0.1/')).toBe(false);
    expect(isSafeOutboundUrl('https://169.254.169.254/')).toBe(false);
  });
});

describe('resolved-IP validation (DNS-rebinding defence)', () => {
  it('flags private, loopback, link-local and metadata addresses', () => {
    const blocked = [
      '127.0.0.1',
      '10.0.0.1',
      '172.16.5.5',
      '172.31.255.255',
      '192.168.0.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '::1',
      'fe80::1',
      'fc00::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.1',
    ];
    for (const ip of blocked) {
      expect(isBlockedResolvedIp(ip)).toBe(true);
    }
  });

  it('allows public IPv4 and IPv6 addresses', () => {
    const allowed = [
      '1.1.1.1',
      '8.8.8.8',
      '151.101.1.69',
      '2606:4700::6810:85e5',
      '2001:4860:4860::8888',
    ];
    for (const ip of allowed) {
      expect(isBlockedResolvedIp(ip)).toBe(false);
    }
  });

  it('assertSafeResolvedIps throws on the first private address', () => {
    expect(() => assertSafeResolvedIps(['8.8.8.8'])).not.toThrow();
    expect(() => assertSafeResolvedIps(['8.8.8.8', '10.0.0.1'])).toThrow(
      UrlGuardError
    );
    expect(() => assertSafeResolvedIps(['10.0.0.1'])).toThrow(UrlGuardError);
  });

  const fakeLookup =
    (rows: Array<{ address: string; family: number }>): AddressLookup =>
    async () =>
      rows;

  it('resolveAndValidateHost passes when every resolved address is public', async () => {
    await expect(
      resolveAndValidateHost(
        'api.example.com',
        fakeLookup([
          { address: '93.184.216.34', family: 4 },
          { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
        ])
      )
    ).resolves.toBeUndefined();
  });

  it('resolveAndValidateHost blocks a public hostname that resolves to a private IP (DNS rebinding)', async () => {
    await expect(
      resolveAndValidateHost(
        'innocent.example.com',
        fakeLookup([
          { address: '93.184.216.34', family: 4 },
          { address: '10.0.0.5', family: 4 },
        ])
      )
    ).rejects.toBeInstanceOf(UrlGuardError);

    await expect(
      resolveAndValidateHost(
        'meta.169.254.169.254.nip.io',
        fakeLookup([{ address: '169.254.169.254', family: 4 }])
      )
    ).rejects.toBeInstanceOf(UrlGuardError);
  });

  it('resolveAndValidateHost rejects when resolution yields no addresses', async () => {
    await expect(
      resolveAndValidateHost('empty.example.com', fakeLookup([]))
    ).rejects.toBeInstanceOf(UrlGuardError);
  });
});
