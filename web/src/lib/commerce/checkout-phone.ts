export type MpesaPhoneValidationErrorCode =
  | 'PHONE_REQUIRED'
  | 'PHONE_INVALID_FORMAT';

export type MpesaPhoneNormalizationResult =
  | {
      readonly ok: true;
      readonly normalizedMsisdn: string;
      readonly localDisplay: string;
      readonly maskedMsisdn: string;
    }
  | {
      readonly ok: false;
      readonly code: MpesaPhoneValidationErrorCode;
      readonly message: string;
    };

export interface ProfilePhonePrefillResult {
  readonly initialInputValue: string;
  readonly normalizedMsisdn: string | null;
  readonly source: 'PROFILE' | 'NONE';
  readonly requiresExplicitConfirmation: true;
  readonly profileHadInvalidPhone: boolean;
}

const SAFE_REQUIRED_PHONE_MESSAGE = 'Enter your M-Pesa phone number to continue.';
const SAFE_INVALID_PHONE_MESSAGE =
  'Enter a valid Kenyan M-Pesa mobile number (for example 07XX XXX XXX or 01XX XXX XXX).';

const PERMITTED_PUNCTUATION_AND_SPACE_REGEX = /[\s\-\.\(\)]/g;
const DISALLOWED_CHAR_REGEX = /[^\d\s\-\.\(\)]/;
const CANONICAL_MPESA_REGEX = /^254[71]\d{8}$/;

/**
 * Formats a canonical 12-digit Kenyan mobile number (`2547XXXXXXXX` / `2541XXXXXXXX`)
 * as `2547•••••678` / `2541•••••678`, exposing only country code (`254`),
 * network prefix digit (`7` or `1`), and the final three digits while hiding all
 * five middle digits.
 */
function maskCanonicalMsisdn(canonicalMsisdn: string): string {
  return `${canonicalMsisdn.slice(0, 4)}•••••${canonicalMsisdn.slice(9)}`;
}

/**
 * Validates and normalizes Kenyan mobile numbers for M-Pesa STK Push initiation.
 *
 * Supported formats:
 * - Local 10-digit: `07XXXXXXXX`, `01XXXXXXXX`
 * - Local 9-digit (matching backend): `7XXXXXXXX`, `1XXXXXXXX`
 * - International: `2547XXXXXXXX`, `2541XXXXXXXX`
 * - Optional leading `+`: `+2547XXXXXXXX`, `+2541XXXXXXXX`, `+254 (0)7XXXXXXXX`, `+254 (0)1XXXXXXXX`
 * - Formatting whitespace/separators: spaces, hyphens, dots, parentheses
 *
 * Intentional stricter frontend rule vs. backend `mpesa-phone.util.ts`:
 * Backend strips `+` anywhere in the string, whereas this validator permits `+` ONLY
 * as a single leading character and rejects mid-number `+` (for example `254+712345678`).
 */
export function normalizeMpesaPhoneNumber(
  rawPhone: unknown,
): MpesaPhoneNormalizationResult {
  if (typeof rawPhone !== 'string') {
    return {
      ok: false,
      code: 'PHONE_REQUIRED',
      message: SAFE_REQUIRED_PHONE_MESSAGE,
    };
  }

  const trimmed = rawPhone.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      code: 'PHONE_REQUIRED',
      message: SAFE_REQUIRED_PHONE_MESSAGE,
    };
  }

  const hasLeadingPlus = trimmed.startsWith('+');
  const body = hasLeadingPlus ? trimmed.slice(1) : trimmed;

  // Reject duplicate leading '+' or any mid-number '+' (stricter than backend stripping).
  if (body.includes('+') || DISALLOWED_CHAR_REGEX.test(body)) {
    return {
      ok: false,
      code: 'PHONE_INVALID_FORMAT',
      message: SAFE_INVALID_PHONE_MESSAGE,
    };
  }

  const digits = body.replace(PERMITTED_PUNCTUATION_AND_SPACE_REGEX, '');
  let normalized: string | null = null;

  if (hasLeadingPlus) {
    const intlMatch = /^2540?([71]\d{8})$/.exec(digits);
    if (intlMatch) {
      normalized = `254${intlMatch[1]}`;
    }
  } else {
    const intlMatch = /^2540?([71]\d{8})$/.exec(digits);
    const localTenMatch = /^0([71]\d{8})$/.exec(digits);
    const localNineMatch = /^([71]\d{8})$/.exec(digits);

    if (intlMatch) {
      normalized = `254${intlMatch[1]}`;
    } else if (localTenMatch) {
      normalized = `254${localTenMatch[1]}`;
    } else if (localNineMatch) {
      normalized = `254${localNineMatch[1]}`;
    }
  }

  if (!normalized || !CANONICAL_MPESA_REGEX.test(normalized)) {
    return {
      ok: false,
      code: 'PHONE_INVALID_FORMAT',
      message: SAFE_INVALID_PHONE_MESSAGE,
    };
  }

  return {
    ok: true,
    normalizedMsisdn: normalized,
    localDisplay: `0${normalized.slice(3)}`,
    maskedMsisdn: maskCanonicalMsisdn(normalized),
  };
}

export function isValidMpesaPhoneNumber(rawPhone: unknown): boolean {
  return normalizeMpesaPhoneNumber(rawPhone).ok;
}

/**
 * Masks a valid Kenyan M-Pesa phone number (`2547•••••678` / `2541•••••678`).
 * Returns `null` for invalid inputs without echoing the original value.
 */
export function formatMaskedMpesaPhone(rawPhone: unknown): string | null {
  const result = normalizeMpesaPhoneNumber(rawPhone);
  return result.ok ? result.maskedMsisdn : null;
}

/**
 * Resolves an optional initial phone-input value from `user.phone` without persisting
 * anything to browser storage, URLs, logs, or mutating the user's profile.
 * Always requires explicit learner confirmation before payment initiation.
 */
export function resolveProfileMpesaPhonePrefill(
  profilePhone: string | null | undefined,
): ProfilePhonePrefillResult {
  if (typeof profilePhone !== 'string' || profilePhone.trim().length === 0) {
    return {
      initialInputValue: '',
      normalizedMsisdn: null,
      source: 'NONE',
      requiresExplicitConfirmation: true,
      profileHadInvalidPhone: false,
    };
  }

  const normalized = normalizeMpesaPhoneNumber(profilePhone);
  if (!normalized.ok) {
    return {
      initialInputValue: '',
      normalizedMsisdn: null,
      source: 'NONE',
      requiresExplicitConfirmation: true,
      profileHadInvalidPhone: true,
    };
  }

  return {
    initialInputValue: normalized.localDisplay,
    normalizedMsisdn: normalized.normalizedMsisdn,
    source: 'PROFILE',
    requiresExplicitConfirmation: true,
    profileHadInvalidPhone: false,
  };
}
