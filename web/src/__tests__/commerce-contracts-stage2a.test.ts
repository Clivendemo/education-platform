import { describe, expect, it, vi } from 'vitest';
import { BrowserApiClient } from '@/lib/api/browser-client';
import {
  buildCheckoutHref,
  formatKesFromMinor,
  formatWholeKesBigInt,
  isEntitlementCurrentlyActive,
  parseWholeKesFromMinor,
  resolveResourcePricingDisplay,
  sanitizeCommerceErrorMessage,
} from '@/lib/api/commerce-format';
import { CsrfManager } from '@/lib/api/csrf-manager';
import { ApiClientError, type EntitlementDto } from '@/lib/api/types';

describe('Stage 2A: Commerce API Contracts, BigInt Currency & Fail-Closed Pricing', () => {
  describe('Pure BigInt KES validation & formatting', () => {
    it('formats valid whole-KES minor-unit strings and bigints accurately', () => {
      expect(parseWholeKesFromMinor('100')).toBe(BigInt(1));
      expect(formatKesFromMinor('100')).toBe('KES 1');
      expect(formatKesFromMinor('150000')).toBe('KES 1,500');
      expect(formatKesFromMinor(BigInt(2500000))).toBe('KES 25,000');

      // Verify very large bigint precision > Number.MAX_SAFE_INTEGER without Number() loss
      const largeWhole = formatWholeKesBigInt(BigInt('9007199254740995'));
      expect(largeWhole).toBe('KES 9,007,199,254,740,995');
    });

    it('rejects sub-100, fractional KES, zero, negative, and malformed amounts', () => {
      expect(formatKesFromMinor('50')).toBeNull();
      expect(formatKesFromMinor('150')).toBeNull();
      expect(formatKesFromMinor('0')).toBeNull();
      expect(formatKesFromMinor('-100')).toBeNull();
      expect(formatKesFromMinor(BigInt(-100))).toBeNull();
      expect(formatKesFromMinor('100.00')).toBeNull();
      expect(formatKesFromMinor('abc')).toBeNull();
      expect(formatKesFromMinor(null)).toBeNull();
      expect(formatKesFromMinor(undefined)).toBeNull();
    });
  });

  describe('Fail-closed public pricing resolution', () => {
    const resourceId = '11111111-1111-1111-1111-111111111111';

    it('builds canonical checkout href for PAID_AVAILABLE with valid KES whole amount and offerId', () => {
      const display = resolveResourcePricingDisplay({
        resourceId,
        resourceSlug: 'grade-10-math',
        countryCode: 'KE',
        qualityLabel: 'PREMIUM',
        commerce: {
          isPaid: true,
          isPurchasable: true,
          pricingStatus: 'PAID_AVAILABLE',
          currencyCode: 'KES',
          priceMinor: '25000',
          productId: '22222222-2222-2222-2222-222222222222',
          offerId: '33333333-3333-3333-3333-333333333333',
        },
      });

      expect(display.kind).toBe('PAID_AVAILABLE');
      expect(display.formattedPrice).toBe('KES 250');
      expect(display.canPurchase).toBe(true);
      expect(display.checkoutHref).toBe(
        buildCheckoutHref({
          resourceId,
          offerId: '33333333-3333-3333-3333-333333333333',
          resourceSlug: 'grade-10-math',
          countryCode: 'ke',
        }),
      );
    });

    it('never produces a checkout link for PAID_UNAVAILABLE or invalid PAID_AVAILABLE payloads', () => {
      const unavailable = resolveResourcePricingDisplay({
        resourceId,
        qualityLabel: 'PREMIUM',
        commerce: {
          isPaid: true,
          isPurchasable: false,
          pricingStatus: 'PAID_UNAVAILABLE',
          currencyCode: null,
          priceMinor: null,
          productId: '22222222-2222-2222-2222-222222222222',
          offerId: null,
        },
      });
      expect(unavailable.kind).toBe('PAID_UNAVAILABLE');
      expect(unavailable.canPurchase).toBe(false);
      expect(unavailable.checkoutHref).toBeNull();
      expect(unavailable.isFree).toBe(false);

      const fractionalPaid = resolveResourcePricingDisplay({
        resourceId,
        qualityLabel: 'PREMIUM',
        commerce: {
          isPaid: true,
          isPurchasable: true,
          pricingStatus: 'PAID_AVAILABLE',
          currencyCode: 'KES',
          priceMinor: '150',
          productId: '22222222-2222-2222-2222-222222222222',
          offerId: '33333333-3333-3333-3333-333333333333',
        },
      });
      expect(fractionalPaid.kind).toBe('PAID_UNAVAILABLE');
      expect(fractionalPaid.canPurchase).toBe(false);
      expect(fractionalPaid.checkoutHref).toBeNull();
    });

    it('never falsely advertises missing pricing metadata or PREMIUM resources as FREE', () => {
      const missingOnPremium = resolveResourcePricingDisplay({
        resourceId,
        qualityLabel: 'PREMIUM',
        commerce: undefined,
      });
      expect(missingOnPremium.kind).toBe('PAID_UNAVAILABLE');
      expect(missingOnPremium.isFree).toBe(false);
      expect(missingOnPremium.label).toBe('Purchase unavailable');
      expect(missingOnPremium.checkoutHref).toBeNull();

      const missingOnStandard = resolveResourcePricingDisplay({
        resourceId,
        qualityLabel: 'STANDARD',
        commerce: undefined,
      });
      expect(missingOnStandard.kind).toBe('UNAVAILABLE');
      expect(missingOnStandard.isFree).toBe(false);
      expect(missingOnStandard.label).toBeNull();
      expect(missingOnStandard.checkoutHref).toBeNull();

      const explicitFreeOnStandard = resolveResourcePricingDisplay({
        resourceId,
        qualityLabel: 'VERIFIED',
        commerce: {
          isPaid: false,
          isPurchasable: false,
          pricingStatus: 'FREE',
          currencyCode: null,
          priceMinor: null,
          productId: null,
          offerId: null,
        },
      });
      expect(explicitFreeOnStandard.kind).toBe('FREE');
      expect(explicitFreeOnStandard.isFree).toBe(true);
      expect(explicitFreeOnStandard.label).toBe('Free');
    });
  });

  describe('Advisory entitlement active window checks & learner-safe errors', () => {
    const baseEntitlement: EntitlementDto = {
      id: 'ent-1',
      userId: 'user-1',
      resourceId: 'res-1',
      sourceOrderId: 'ord-1',
      status: 'ACTIVE',
      startsAt: '2026-11-01T00:00:00.000Z',
      endsAt: '2026-12-01T00:00:00.000Z',
      revokedAt: null,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
    };

    const nowMs = Date.parse('2026-11-15T12:00:00.000Z');

    it('evaluates startsAt, endsAt, revokedAt, and status boundaries safely', () => {
      expect(isEntitlementCurrentlyActive(baseEntitlement, nowMs)).toBe(true);
      expect(
        isEntitlementCurrentlyActive({ ...baseEntitlement, endsAt: null }, nowMs),
      ).toBe(true);
      expect(
        isEntitlementCurrentlyActive(
          { ...baseEntitlement, revokedAt: '2026-11-10T00:00:00.000Z' },
          nowMs,
        ),
      ).toBe(false);
      expect(
        isEntitlementCurrentlyActive(
          { ...baseEntitlement, startsAt: '2026-11-20T00:00:00.000Z' },
          nowMs,
        ),
      ).toBe(false);
      expect(
        isEntitlementCurrentlyActive(
          { ...baseEntitlement, endsAt: '2026-11-15T12:00:00.000Z' },
          nowMs,
        ),
      ).toBe(false);
      expect(
        isEntitlementCurrentlyActive({ ...baseEntitlement, status: 'EXPIRED' }, nowMs),
      ).toBe(false);
    });

    it('sanitizes commerce error codes without leaking internal tokens', () => {
      expect(sanitizeCommerceErrorMessage('MPESA_PROVIDER_ERROR')).toContain(
        'Check your order status',
      );
      expect(sanitizeCommerceErrorMessage('ALREADY_ENTITLED')).toContain('active access');
    });
  });

  describe('BrowserApiClient typed commerce contracts & CSRF/409 safety', () => {
    it('dispatches authenticated GET/POST commerce endpoints cleanly and preserves 409 non-retry', async () => {
      const requests: Array<{ url: string; method: string; headers: Record<string, string> }> =
        [];

      const mockFetch: typeof fetch = vi.fn(async (input, init) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        const headers = (init?.headers ?? {}) as Record<string, string>;
        requests.push({ url, method, headers });

        if (url.endsWith('/auth/csrf')) {
          return new Response(
            JSON.stringify({
              data: { csrfToken: 'v1.csrf.test_token', expiresInSeconds: 3600 },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        if (url.endsWith('/products/prod-1')) {
          return new Response(
            JSON.stringify({
              data: {
                id: 'prod-1',
                name: 'Grade 10 Math',
                productType: 'RESOURCE',
                resourceId: 'res-1',
                bundleId: null,
                status: 'ACTIVE',
                createdAt: '2026-11-01T00:00:00.000Z',
                updatedAt: '2026-11-01T00:00:00.000Z',
                activeOffers: [],
              },
            }),
            { status: 200 },
          );
        }

        if (url.endsWith('/me/entitlements')) {
          return new Response(JSON.stringify({ data: [] }), { status: 200 });
        }

        if (url.endsWith('/me/orders')) {
          return new Response(JSON.stringify({ data: [] }), { status: 200 });
        }

        if (url.endsWith('/orders/ord-1')) {
          return new Response(
            JSON.stringify({
              data: {
                id: 'ord-1',
                userId: 'usr-1',
                currencyCode: 'KES',
                totalMinor: '25000',
                status: 'PENDING',
                idempotencyKey: '550e8400-e29b-41d4-a716-446655440000',
                recoveryStatus: 'READY_TO_PAY',
                canRetryPayment: true,
                createdAt: '2026-11-01T00:00:00.000Z',
                updatedAt: '2026-11-01T00:00:00.000Z',
              },
            }),
            { status: 200 },
          );
        }

        if (url.endsWith('/payments/pay-1')) {
          return new Response(
            JSON.stringify({
              data: {
                id: 'pay-1',
                orderId: 'ord-1',
                providerCode: 'MPESA',
                providerReference: null,
                providerTransactionId: null,
                verifiedReceiptNumber: null,
                receiptVerificationSource: null,
                amountMinor: '25000',
                currencyCode: 'KES',
                status: 'PROCESSING',
                requestedAt: '2026-11-01T00:00:00.000Z',
                completedAt: null,
                failedAt: null,
                failureReason: null,
                createdAt: '2026-11-01T00:00:00.000Z',
                updatedAt: '2026-11-01T00:00:00.000Z',
              },
            }),
            { status: 200 },
          );
        }

        if (url.endsWith('/payments') && method === 'POST') {
          return new Response(
            JSON.stringify({
              error: {
                code: 'ORDER_PAYMENT_IN_PROGRESS',
                message: 'Active payment verification is already in progress.',
              },
            }),
            { status: 409 },
          );
        }

        throw new Error(`Unexpected request: ${method} ${url}`);
      });

      const csrf = new CsrfManager({ fetchImpl: mockFetch, channelFactory: () => null });
      const client = new BrowserApiClient({ csrfManager: csrf, fetchImpl: mockFetch });

      const product = await client.getProductById('prod-1');
      expect(product.id).toBe('prod-1');

      const ents = await client.getUserEntitlements();
      expect(ents).toEqual([]);

      const orders = await client.getUserOrders();
      expect(orders).toEqual([]);

      const order = await client.getOrderById('ord-1');
      expect(order.totalMinor).toBe('25000');

      const payment = await client.getPaymentById('pay-1');
      expect(payment.providerReference).toBeNull();

      await expect(
        client.initiatePayment({
          orderId: 'ord-1',
          providerCode: 'MPESA',
          phoneNumber: '0712345678',
        }),
      ).rejects.toMatchObject({
        status: 409,
        code: 'ORDER_PAYMENT_IN_PROGRESS',
      } satisfies Partial<ApiClientError>);

      const postPayments = requests.filter(
        (r) => r.method === 'POST' && r.url.endsWith('/payments'),
      );
      expect(postPayments).toHaveLength(1);
      expect(postPayments[0].headers['X-CSRF-Token']).toBe('v1.csrf.test_token');
    });
  });
});
