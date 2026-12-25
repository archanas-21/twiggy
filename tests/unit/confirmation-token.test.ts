import { describe, expect, it } from 'vitest';
import {
  computeAddressHash,
  computeCartFingerprint,
  dec,
  generateConfirmationToken,
  sha256Hex,
} from '@twiggy/core';

describe('confirmation token primitives', () => {
  it('generates 256-bit URL-safe tokens', () => {
    const token = generateConfirmationToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url').length).toBe(32);
  });

  it('is unpredictable: 1000 tokens are all unique', () => {
    const set = new Set<string>();
    for (let i = 0; i < 1000; i++) set.add(generateConfirmationToken());
    expect(set.size).toBe(1000);
  });

  it('sha256Hex is deterministic and 64 hex chars', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('abc')).toBe(sha256Hex('abc'));
    expect(sha256Hex('abd')).not.toBe(sha256Hex('abc'));
  });
});

describe('computeCartFingerprint binds user + cart + totals + address', () => {
  const base = {
    userId: 'user-1',
    restaurantId: 'R004',
    addressId: 'addr-1',
    addressHash: computeAddressHash({ label: 'Home', line1: '12 MG Road', area: 'Central', city: 'Bengaluru', lat: 12.97, lng: 77.59 }),
    items: [
      { dishId: 'D0001', unitPrice: dec('120.00'), quantity: 1 },
      { dishId: 'D0002', unitPrice: dec('80.50'), quantity: 2 },
    ],
    subtotal: dec('281.00'),
    total: dec('358.15'),
  };

  it('is stable for identical inputs', () => {
    expect(computeCartFingerprint(base)).toBe(computeCartFingerprint({ ...base, items: [...base.items] }));
  });

  it('is independent of item ordering', () => {
    const reversed = { ...base, items: [...base.items].reverse() };
    expect(computeCartFingerprint(reversed)).toBe(computeCartFingerprint(base));
  });

  it('changes when the user changes', () => {
    expect(computeCartFingerprint({ ...base, userId: 'user-2' })).not.toBe(computeCartFingerprint(base));
  });

  it('changes when quantity, price or dish changes', () => {
    const qty = { ...base, items: [{ ...base.items[0], quantity: 2 }, base.items[1]] };
    expect(computeCartFingerprint(qty)).not.toBe(computeCartFingerprint(base));
    const price = { ...base, items: [{ ...base.items[0], unitPrice: dec('125.00') }, base.items[1]] };
    expect(computeCartFingerprint(price)).not.toBe(computeCartFingerprint(base));
    const dish = { ...base, items: [{ ...base.items[0], dishId: 'D0003' }, base.items[1]] };
    expect(computeCartFingerprint(dish)).not.toBe(computeCartFingerprint(base));
  });

  it('changes when totals or the delivery address change', () => {
    expect(computeCartFingerprint({ ...base, total: dec('358.16') })).not.toBe(computeCartFingerprint(base));
    expect(computeCartFingerprint({ ...base, subtotal: dec('282.00') })).not.toBe(computeCartFingerprint(base));
    const otherAddressHash = computeAddressHash({ label: 'Home', line1: '99 Brigade Road', area: 'Central', city: 'Bengaluru', lat: 12.97, lng: 77.59 });
    expect(computeCartFingerprint({ ...base, addressHash: otherAddressHash })).not.toBe(computeCartFingerprint(base));
    expect(computeCartFingerprint({ ...base, addressId: 'addr-2' })).not.toBe(computeCartFingerprint(base));
  });

  it('computeAddressHash is sensitive to every address component', () => {
    const a = { label: 'Home', line1: '12 MG Road', area: 'Central', city: 'Bengaluru', lat: 12.97, lng: 77.59 };
    expect(computeAddressHash(a)).toBe(computeAddressHash({ ...a }));
    expect(computeAddressHash({ ...a, line1: '13 MG Road' })).not.toBe(computeAddressHash(a));
    expect(computeAddressHash({ ...a, lat: 12.98 })).not.toBe(computeAddressHash(a));
    expect(computeAddressHash({ ...a, city: 'Mumbai' })).not.toBe(computeAddressHash(a));
  });
});
