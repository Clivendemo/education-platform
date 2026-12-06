export type CanonicalRoleSlug =
  | 'verified_teacher'
  | 'contributor'
  | 'system_admin'
  | 'content_manager'
  | 'content_reviewer'
  | 'standard_user';

interface CanonicalRoleSpec {
  readonly slug: CanonicalRoleSlug;
  readonly label: string;
  readonly precedence: number;
}

const CANONICAL_ROLE_SPECS: Readonly<Record<CanonicalRoleSlug, CanonicalRoleSpec>> = {
  verified_teacher: {
    slug: 'verified_teacher',
    label: 'Verified Teacher',
    precedence: 1,
  },
  contributor: {
    slug: 'contributor',
    label: 'Approved Contributor',
    precedence: 2,
  },
  system_admin: {
    slug: 'system_admin',
    label: 'System Administrator',
    precedence: 3,
  },
  content_manager: {
    slug: 'content_manager',
    label: 'Content Manager',
    precedence: 4,
  },
  content_reviewer: {
    slug: 'content_reviewer',
    label: 'Content Reviewer',
    precedence: 5,
  },
  standard_user: {
    slug: 'standard_user',
    label: 'Member',
    precedence: 6,
  },
};

const BASELINE_ROLE_FALLBACK = 'Member';

export interface AccountRoleDisplay {
  readonly primaryLabel: string;
  readonly additionalLabels: readonly string[];
  readonly summaryLabel: string;
  readonly hasVerifiedTeacherRole: boolean;
  readonly hasContributorRole: boolean;
}

function lookupCanonicalRole(rawRole: unknown): CanonicalRoleSpec | null {
  if (typeof rawRole !== 'string') {
    return null;
  }
  const normalized = rawRole.trim().toLowerCase();
  if (!normalized || !Object.prototype.hasOwnProperty.call(CANONICAL_ROLE_SPECS, normalized)) {
    return null;
  }
  return CANONICAL_ROLE_SPECS[normalized as CanonicalRoleSlug];
}

export function getAccountRoleDisplay(
  roles: readonly string[] | null | undefined,
): AccountRoleDisplay {
  if (!Array.isArray(roles) || roles.length === 0) {
    return {
      primaryLabel: BASELINE_ROLE_FALLBACK,
      additionalLabels: [],
      summaryLabel: BASELINE_ROLE_FALLBACK,
      hasVerifiedTeacherRole: false,
      hasContributorRole: false,
    };
  }

  const recognizedBySlug = new Map<CanonicalRoleSlug, CanonicalRoleSpec>();
  for (const rawRole of roles) {
    const spec = lookupCanonicalRole(rawRole);
    if (spec && !recognizedBySlug.has(spec.slug)) {
      recognizedBySlug.set(spec.slug, spec);
    }
  }

  if (recognizedBySlug.size === 0) {
    return {
      primaryLabel: BASELINE_ROLE_FALLBACK,
      additionalLabels: [],
      summaryLabel: BASELINE_ROLE_FALLBACK,
      hasVerifiedTeacherRole: false,
      hasContributorRole: false,
    };
  }

  const sortedSpecs = Array.from(recognizedBySlug.values()).sort(
    (a, b) => a.precedence - b.precedence,
  );
  const elevatedSpecs = sortedSpecs.filter((spec) => spec.slug !== 'standard_user');
  const displaySpecs = elevatedSpecs.length > 0 ? elevatedSpecs : sortedSpecs;

  const primaryLabel = displaySpecs[0].label;
  const additionalLabels = displaySpecs.slice(1).map((spec) => spec.label);
  const summaryLabel = [primaryLabel, ...additionalLabels].join(' · ');

  return {
    primaryLabel,
    additionalLabels,
    summaryLabel,
    hasVerifiedTeacherRole: recognizedBySlug.has('verified_teacher'),
    hasContributorRole: recognizedBySlug.has('contributor'),
  };
}
