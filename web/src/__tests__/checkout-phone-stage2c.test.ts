import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatMaskedMpesaPhone,
  isValidMpesaPhoneNumber,
  normalizeMpesaPhoneNumber,
  resolveProfileMpesaPhonePrefill,
} from '@/lib/commerce/checkout-phone';

describe('Stage 2C Phase 1: M-Pesa Phone Normalization, Masking & Profile Prefill', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('normalizeMpesaPhoneNumber & isValidMpesaPhoneNumber', () => {
    it('normalizes valid Kenyan 07, 01, 2547, 2541, +254, +254 (0), and 9-digit mobile formats', () => {
      const validCases: Array<[string, string, string, string]> = [
        ['0712345678', '254712345678', '0712345678', '2547•••••678'],
        ['0112345678', '254112345678', '0112345678', '2541•••••678'],
        ['254712345678', '254712345678', '0712345678', '2547•••••678'],
        ['254112345678', '254112345678', '0112345678', '2541•••••678'],
        ['+254712345678', '254712345678', '0712345678', '2547•••••678'],
        ['+254112345678', '254112345678', '0112345678', '2541•••••678'],
        ['  +254 (712) 345-678  ', '254712345678', '0712345678', '2547•••••678'],
        ['0712 345.678', '254712345678', '0712345678', '2547•••••678'],
        ['+254 (0)712 345 678', '254712345678', '0712345678', '2547•••••678'],
        ['+254 0112-345-678', '254112345678', '0112345678', '2541•••••678'],
        ['712345678', '254712345678', '0712345678', '2547•••••678'],
        ['112345678', '254112345678', '0112345678', '2541•••••678'],
      ];

      for (const [input, expectedMsisdn, expectedLocal, expectedMasked] of validCases) {
        const result = normalizeMpesaPhoneNumber(input);
        expect(result).toEqual({
          ok: true,
          normalizedMsisdn: expectedMsisdn,
          localDisplay: expectedLocal,
          maskedMsisdn: expectedMasked,
        });
        expect(isValidMpesaPhoneNumber(input)).toBe(true);
      }
    });

    it('rejects missing or whitespace-only inputs as PHONE_REQUIRED', () => {
      for (const emptyInput of ['', '   ', '\t\n', null, undefined]) {
        const result = normalizeMpesaPhoneNumber(emptyInput);
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.code).toBe('PHONE_REQUIRED');
        }
        expect(isValidMpesaPhoneNumber(emptyInput)).toBe(false);
      }
    });

    it('rejects mid-number "+" as stricter frontend validation and never echoes raw input', () => {
      const midPlusCases = [
        '254+712345678',
        '0712+345678',
        '++254712345678',
        '+254+712345678',
        '+0712345678',
      ];

      for (const input of midPlusCases) {
        const result = normalizeMpesaPhoneNumber(input);
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.code).toBe('PHONE_INVALID_FORMAT');
          expect(result.message).not.toContain(input);
          expect(result.message).not.toContain('712345678');
        }
        expect(isValidMpesaPhoneNumber(input)).toBe(false);
      }
    });

    it('rejects landlines, non-Kenyan numbers, unsupported prefixes, wrong lengths, and alpha characters', () => {
      const invalidCases = [
        '0201234567',
        '+255712345678',
        '+256712345678',
        '+14155551234',
        '0812345678',
        '254912345678',
        '071234567',
        '07123456789',
        '2547123456789',
        '0712abc678',
        '0712_345_678',
      ];

      for (const input of invalidCases) {
        const result = normalizeMpesaPhoneNumber(input);
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.code).toBe('PHONE_INVALID_FORMAT');
          expect(result.message).not.toContain(input);
        }
      }
    });
  });

  describe('formatMaskedMpesaPhone', () => {
    it('masks all five middle digits and reveals only country code, network digit, and last three digits', () => {
      const masked = formatMaskedMpesaPhone('254712345678');
      expect(masked).toBe('2547•••••678');
      expect(masked?.startsWith('2547')).toBe(true);
      expect(masked?.endsWith('678')).toBe(true);
      expect(masked).not.toContain('12345');
      expect(masked).toMatch(/^254[71]•{5}\d{3}$/);

      expect(formatMaskedMpesaPhone('+254 112 345 999')).toBe('2541•••••999');
    });

    it('returns null for invalid numbers and never echoes raw input', () => {
      expect(formatMaskedMpesaPhone('0201234567')).toBeNull();
      expect(formatMaskedMpesaPhone('254+712345678')).toBeNull();
      expect(formatMaskedMpesaPhone('')).toBeNull();
      expect(formatMaskedMpesaPhone(null)).toBeNull();
    });
  });

  describe('resolveProfileMpesaPhonePrefill', () => {
    it('prefills a valid profile phone cleanly with explicit confirmation required and zero storage access', () => {
      const localStorageGetSpy = vi.spyOn(window, 'localStorage', 'get');
      const sessionStorageGetSpy = vi.spyOn(window, 'sessionStorage', 'get');

      const result = resolveProfileMpesaPhonePrefill('+254 712 345 678');
      expect(result).toEqual({
        initialInputValue: '0712345678',
        normalizedMsisdn: '254712345678',
        source: 'PROFILE',
        requiresExplicitConfirmation: true,
        profileHadInvalidPhone: false,
      });

      expect(localStorageGetSpy).not.toHaveBeenCalled();
      expect(sessionStorageGetSpy).not.toHaveBeenCalled();
    });

    it('returns empty prefill when profile phone is missing or invalid', () => {
      expect(resolveProfileMpesaPhonePrefill(null)).toEqual({
        initialInputValue: '',
        normalizedMsisdn: null,
        source: 'NONE',
        requiresExplicitConfirmation: true,
        profileHadInvalidPhone: false,
      });

      expect(resolveProfileMpesaPhonePrefill('   ')).toEqual({
        initialInputValue: '',
        normalizedMsisdn: null,
        source: 'NONE',
        requiresExplicitConfirmation: true,
        profileHadInvalidPhone: false,
      });

      expect(resolveProfileMpesaPhonePrefill('+447911123456')).toEqual({
        initialInputValue: '',
        normalizedMsisdn: null,
        source: 'NONE',
        requiresExplicitConfirmation: true,
        profileHadInvalidPhone: true,
      });
    });
  });
});
