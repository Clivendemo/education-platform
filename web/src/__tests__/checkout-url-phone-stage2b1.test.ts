import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { CheckoutShell } from '@/components/checkout/checkout-shell';
import { BrowserApiClient } from '@/lib/api/browser-client';
import type { AuthenticatedUserProfile } from '@/lib/api/types';
import { AuthProvider } from '@/lib/auth/auth-context';
import {
  buildCheckoutIdempotencyStorageKey,
  CHECKOUT_IDEMPOTENCY_STORAGE_PREFIX,
  clearCheckoutIdempotencyKey,
  getOrCreateCheckoutIdempotencyKey,
  readCheckoutIdempotencyRecord,
} from '@/lib/commerce/checkout-idempotency';
import {
  buildCheckoutOrderRecoveryHref,
  buildValidatedCheckoutLoginHref,
  buildValidatedCheckoutRegisterHref,
  normalizeEntityUuid,
  parseCheckoutSearchParams,
  resolveSafeCheckoutReturnPath,
} from '@/lib/commerce/checkout-url';

const mockReplace = vi.fn();
let currentSearchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: vi.fn(),
    refresh: vi.fn(),
  }),
  useSearchParams: () => currentSearchParams,
}));

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const RESOURCE_ID_SEED = '11111111-1111-1111-1111-111111111111';
const OFFER_ID_SEED = '22222222-2222-2222-2222-222222222222';
const OFFER_ID_B = '33333333-3333-3333-3333-333333333333';
const ORDER_ID_SEED = '44444444-4444-4444-4444-444444444444';
const USER_ID_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_ID_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const mockTeacher: AuthenticatedUserProfile = {
  id: USER_ID_A,
  email: 'teacher@school.ac.ke',
  phone: '254712345678',
  displayName: 'Mwalimu Amina',
  status: 'ACTIVE',
  roles: ['teacher'],
  permissions: [],
  savedResourceVersionIds: [],
  school: null,
  profileData: {
    curriculum: 'CBC',
    selfDeclaredGrades: [],
    selfDeclaredSubjects: [],
    tscNumber: null,
    schoolId: null,
    countyId: null,
    subCountyId: null,
    wardId: null,
    bio: null,
  },
  createdAt: '2026-11-14T00:00:00.000Z',
  updatedAt: '2026-11-14T00:00:00.000Z',
};

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    dump: () => Object.fromEntries(store.entries()),
  };
}

describe('Stage 2B.1: Checkout URL Validation, Redirect Safety & Scoped Idempotency', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockReplace.mockReset();
    currentSearchParams = new URLSearchParams();
    window.sessionStorage.clear();
  });

  describe('Entity UUID acceptance matching backend contract & canonical URL parsing', () => {
    it('accepts non-v4 seeded/PostgreSQL UUIDs while rejecting non-UUID strings', () => {
      expect(normalizeEntityUuid('11111111-1111-1111-1111-111111111111')).toBe(
        '11111111-1111-1111-1111-111111111111',
      );
      expect(normalizeEntityUuid('00000000-0000-0000-0000-000000000001')).toBe(
        '00000000-0000-0000-0000-000000000001',
      );
      expect(normalizeEntityUuid('  550E8400-E29B-41D4-A716-446655440000  ')).toBe(
        '550e8400-e29b-41d4-a716-446655440000',
      );
      expect(normalizeEntityUuid('not-a-uuid')).toBeNull();
      expect(normalizeEntityUuid('12345')).toBeNull();
    });

    it('retains only validated checkout params and strips price/phone/arbitrary tampering params', () => {
      const parsed = parseCheckoutSearchParams(
        new URLSearchParams(
          `resourceId=${RESOURCE_ID_SEED}&offerId=${OFFER_ID_SEED}&resourceSlug=Grade-10-Physics&country=KE&price=1&amount=50&phone=254712345678&next=https://evil.test`,
        ),
      );

      expect(parsed.mode).toBe('RESOURCE_OFFER');
      if (parsed.mode !== 'RESOURCE_OFFER') {
        throw new Error('Expected RESOURCE_OFFER mode');
      }
      expect(parsed.resourceId).toBe(RESOURCE_ID_SEED);
      expect(parsed.offerId).toBe(OFFER_ID_SEED);
      expect(parsed.resourceSlug).toBe('grade-10-physics');
      expect(parsed.country).toBe('ke');
      expect(parsed.canonicalPath).toBe(
        `/checkout?resourceId=${RESOURCE_ID_SEED}&offerId=${OFFER_ID_SEED}&resourceSlug=grade-10-physics&country=ke`,
      );
      expect(parsed.canonicalPath).not.toContain('price=');
      expect(parsed.canonicalPath).not.toContain('amount=');
      expect(parsed.canonicalPath).not.toContain('phone=');
      expect(parsed.canonicalPath).not.toContain('evil.test');
    });

    it('drops unsafe resourceSlug and invalid country values while preserving valid order recovery URL', () => {
      const parsed = parseCheckoutSearchParams(
        new URLSearchParams(
          `orderId=${ORDER_ID_SEED}&resourceSlug=../../admin&country=kenya&price=0`,
        ),
      );

      expect(parsed).toEqual({
        mode: 'ORDER_RECOVERY',
        orderId: ORDER_ID_SEED,
        resourceSlug: null,
        country: null,
        canonicalPath: `/checkout?orderId=${ORDER_ID_SEED}`,
        resourceBackHref: '/ke/resources',
      });
      expect(buildCheckoutOrderRecoveryHref({ orderId: ORDER_ID_SEED })).toBe(
        `/checkout?orderId=${ORDER_ID_SEED}`,
      );
    });

    it('fails closed on missing or malformed checkout identifiers', () => {
      expect(parseCheckoutSearchParams(new URLSearchParams())).toMatchObject({
        mode: 'INVALID',
        reason: 'MISSING_PARAMETERS',
        resourceBackHref: '/ke/resources',
      });

      expect(
        parseCheckoutSearchParams(new URLSearchParams('orderId=bad-order&resourceSlug=cbc-notes')),
      ).toMatchObject({
        mode: 'INVALID',
        reason: 'INVALID_ORDER_ID',
        resourceBackHref: '/ke/resources/cbc-notes',
      });

      expect(
        parseCheckoutSearchParams(new URLSearchParams(`resourceId=${RESOURCE_ID_SEED}`)),
      ).toMatchObject({
        mode: 'INVALID',
        reason: 'MISSING_OFFER_ID',
      });

      expect(
        parseCheckoutSearchParams(
          new URLSearchParams(`resourceId=bad-uuid&offerId=${OFFER_ID_SEED}`),
        ),
      ).toMatchObject({
        mode: 'INVALID',
        reason: 'INVALID_RESOURCE_ID',
      });

      expect(
        parseCheckoutSearchParams(
          new URLSearchParams(`resourceId=${RESOURCE_ID_SEED}&offerId=bad-offer`),
        ),
      ).toMatchObject({
        mode: 'INVALID',
        reason: 'INVALID_OFFER_ID',
      });
    });
  });

  describe('Redirect safety via existing validateRedirectDestination()', () => {
    it('builds safe login/register next links and blocks external/protocol-relative open redirects', () => {
      const canonical = `/checkout?resourceId=${RESOURCE_ID_SEED}&offerId=${OFFER_ID_SEED}`;
      const loginHref = buildValidatedCheckoutLoginHref(canonical);
      const registerHref = buildValidatedCheckoutRegisterHref(canonical);

      expect(loginHref).toBe(`/login?next=${encodeURIComponent(canonical)}`);
      expect(registerHref).toBe(`/register?next=${encodeURIComponent(canonical)}`);

      expect(buildValidatedCheckoutLoginHref('https://evil.example/checkout')).toBe(
        '/login?next=%2Fcheckout',
      );
      expect(buildValidatedCheckoutLoginHref('//evil.example/checkout')).toBe(
        '/login?next=%2Fcheckout',
      );
      expect(buildValidatedCheckoutLoginHref('/dashboard/profile')).toBe(
        '/login?next=%2Fcheckout',
      );

      expect(resolveSafeCheckoutReturnPath('//attacker.test')).toBe('/dashboard/profile');
      expect(resolveSafeCheckoutReturnPath(canonical)).toBe(canonical);
    });
  });

  describe('User, resource, and offer scoped idempotency storage without PII', () => {
    it('persists stable UUID v4 per (userId, resourceId, offerId) and isolates across users/offers', () => {
      const storage = createMemoryStorage();
      const scopeA = {
        userId: USER_ID_A,
        resourceId: RESOURCE_ID_SEED,
        offerId: OFFER_ID_SEED,
      };
      const scopeDifferentUser = {
        userId: USER_ID_B,
        resourceId: RESOURCE_ID_SEED,
        offerId: OFFER_ID_SEED,
      };
      const scopeDifferentOffer = {
        userId: USER_ID_A,
        resourceId: RESOURCE_ID_SEED,
        offerId: OFFER_ID_B,
      };

      const first = getOrCreateCheckoutIdempotencyKey(scopeA, storage);
      const replay = getOrCreateCheckoutIdempotencyKey(scopeA, storage);
      const otherUser = getOrCreateCheckoutIdempotencyKey(scopeDifferentUser, storage);
      const otherOffer = getOrCreateCheckoutIdempotencyKey(scopeDifferentOffer, storage);

      expect(first.key).toMatch(UUID_V4_PATTERN);
      expect(replay).toEqual(first);
      expect(otherUser.key).not.toBe(first.key);
      expect(otherOffer.key).not.toBe(first.key);

      const expectedStorageKey = buildCheckoutIdempotencyStorageKey(scopeA);
      expect(expectedStorageKey).toBe(
        `${CHECKOUT_IDEMPOTENCY_STORAGE_PREFIX}:${USER_ID_A}:${RESOURCE_ID_SEED}:${OFFER_ID_SEED}`,
      );

      const dumped = JSON.stringify(storage.dump());
      expect(dumped).not.toContain('254712345678');
      expect(dumped).not.toContain('teacher@school.ac.ke');
      expect(dumped).not.toContain('phone');

      clearCheckoutIdempotencyKey(scopeA, storage);
      expect(readCheckoutIdempotencyRecord(scopeA, storage)).toBeNull();
    });

    it('rejects non-v4 corrupted stored idempotency keys and regenerates a valid UUID v4', () => {
      const storage = createMemoryStorage();
      const scope = {
        userId: USER_ID_A,
        resourceId: RESOURCE_ID_SEED,
        offerId: OFFER_ID_SEED,
      };
      const storageKey = buildCheckoutIdempotencyStorageKey(scope);
      storage.setItem(
        storageKey,
        JSON.stringify({
          key: '11111111-1111-1111-1111-111111111111',
          createdAtIso: '2026-11-14T00:00:00.000Z',
        }),
      );

      expect(readCheckoutIdempotencyRecord(scope, storage)).toBeNull();
      const regenerated = getOrCreateCheckoutIdempotencyKey(scope, storage);
      expect(regenerated.key).toMatch(UUID_V4_PATTERN);
    });
  });

  describe('CheckoutShell auth gating & Stage 2B.1 network isolation', () => {
    it('redirects unauthenticated users to /login?next=<validated-checkout-url> without calling commerce APIs', async () => {
      currentSearchParams = new URLSearchParams(
        `resourceId=${RESOURCE_ID_SEED}&offerId=${OFFER_ID_SEED}&price=1&phone=254712345678`,
      );

      const apiClient = new BrowserApiClient();
      const requestSpy = vi.spyOn(apiClient, 'request');
      const checkoutOrderSpy = vi.spyOn(apiClient, 'createCheckoutOrder');
      const initiatePaymentSpy = vi.spyOn(apiClient, 'initiatePayment');

      render(
        React.createElement(AuthProvider, {
          apiClient,
          initialUser: null,
          skipInitialFetch: true,
          children: React.createElement(CheckoutShell),
        }),
      );

      const expectedCanonical = `/checkout?resourceId=${RESOURCE_ID_SEED}&offerId=${OFFER_ID_SEED}`;
      const expectedLoginHref = `/login?next=${encodeURIComponent(expectedCanonical)}`;

      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith(expectedLoginHref);
      });

      expect(screen.getByTestId('checkout-signin-link').getAttribute('href')).toBe(
        expectedLoginHref,
      );
      expect(requestSpy).not.toHaveBeenCalled();
      expect(checkoutOrderSpy).not.toHaveBeenCalled();
      expect(initiatePaymentSpy).not.toHaveBeenCalled();
    });

    it('initializes scoped idempotency record for authenticated users without issuing order or payment calls', async () => {
      currentSearchParams = new URLSearchParams(
        `resourceId=${RESOURCE_ID_SEED}&offerId=${OFFER_ID_SEED}&resourceSlug=cbc-math&country=ke`,
      );

      const apiClient = new BrowserApiClient();
      const requestSpy = vi.spyOn(apiClient, 'request');
      const checkoutOrderSpy = vi.spyOn(apiClient, 'createCheckoutOrder');
      const initiatePaymentSpy = vi.spyOn(apiClient, 'initiatePayment');

      render(
        React.createElement(AuthProvider, {
          apiClient,
          initialUser: mockTeacher,
          skipInitialFetch: true,
          children: React.createElement(CheckoutShell),
        }),
      );

      expect(await screen.findByTestId('checkout-foundation-ready')).toBeDefined();
      expect(mockReplace).not.toHaveBeenCalled();

      await waitFor(() => {
        const record = readCheckoutIdempotencyRecord({
          userId: USER_ID_A,
          resourceId: RESOURCE_ID_SEED,
          offerId: OFFER_ID_SEED,
        });
        expect(record?.key).toMatch(UUID_V4_PATTERN);
      });

      expect(requestSpy).not.toHaveBeenCalled();
      expect(checkoutOrderSpy).not.toHaveBeenCalled();
      expect(initiatePaymentSpy).not.toHaveBeenCalled();
    });

    it('renders safe error state for malformed params without redirecting to login', () => {
      currentSearchParams = new URLSearchParams('resourceId=bad&offerId=bad&resourceSlug=cbc-math');

      const apiClient = new BrowserApiClient();
      render(
        React.createElement(AuthProvider, {
          apiClient,
          initialUser: null,
          skipInitialFetch: true,
          children: React.createElement(CheckoutShell),
        }),
      );

      expect(screen.getByTestId('checkout-invalid-state')).toBeDefined();
      expect(screen.getByTestId('checkout-invalid-back-link').getAttribute('href')).toBe(
        '/ke/resources/cbc-math',
      );
      expect(mockReplace).not.toHaveBeenCalled();
    });
  });
});
