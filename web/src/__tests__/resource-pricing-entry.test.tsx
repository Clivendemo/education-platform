import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DiscoveryResourceCard } from '@/components/discovery/discovery-resource-card';
import { DownloadButton } from '@/components/resource-detail/download-button';
import { ResourceDetailShell } from '@/components/resource-detail/resource-detail-shell';
import { browserApiClient } from '@/lib/api/browser-client';
import {
  ApiClientError,
  type CatalogueResourceDetailDto,
  type CatalogueResourceItemDto,
} from '@/lib/api/types';

vi.mock('next/navigation', () => ({
  usePathname: () => '/ke/resources/grade-10-physics-notes',
  useSearchParams: () => new URLSearchParams(),
}));

const baseItem: CatalogueResourceItemDto = {
  id: '11111111-1111-1111-1111-111111111111',
  title: 'Grade 10 Physics Revision Guide',
  slug: 'grade-10-physics-notes',
  description: 'Structured CBC Senior School Physics notes and worked examples.',
  qualityLabel: 'STANDARD',
  quality: {
    label: 'STANDARD',
    displayMark: null,
    isVerified: false,
    verifiedAt: null,
  },
  resourceType: {
    id: 'rt-1',
    code: 'NOTES_REVISION',
    name: 'Notes & Revision',
    slug: 'notes-revision',
    pillar: 'NOTES_REVISION',
  },
  country: {
    id: 'ke-1',
    name: 'Kenya',
    isoCode: 'KE',
    urlPrefix: 'ke',
  },
  curriculum: { id: 'cbc', code: 'CBC', name: 'Competency-Based Curriculum' },
  curriculumVersion: null,
  educationLevel: null,
  grade: { id: 'g10', code: 'GRADE_10', name: 'Grade 10' },
  pathway: null,
  subject: { id: 'phy', code: 'PHY', name: 'Physics' },
  topic: null,
  school: null,
  academicYear: 2026,
  term: 1,
  publishedVersion: {
    id: 'pv-1',
    versionNumber: 1,
    versionLabel: 'v1.0',
    title: 'Grade 10 Physics Revision Guide',
    publishedAt: '2026-03-01T08:00:00.000Z',
  },
  fileCount: 1,
  primaryFile: {
    id: 'file-1',
    originalFilename: 'physics-notes.pdf',
    fileExtension: 'pdf',
    fileType: 'MAIN_DOCUMENT',
    mimeType: 'application/pdf',
    fileSizeBytes: 512000,
  },
};

const baseDetail: CatalogueResourceDetailDto = {
  ...baseItem,
  qualityLabel: 'PREMIUM',
  quality: {
    label: 'PREMIUM',
    displayMark: '⭐',
    isVerified: false,
    verifiedAt: null,
  },
  sourceName: null,
  sourceReference: null,
  publishedVersion: baseItem.publishedVersion!,
  files: [
    {
      ...baseItem.primaryFile!,
      isPrimary: true,
      sequenceOrder: 1,
    },
  ],
};

describe('Stage 2A: Public Pricing Entry Points & Download Error Recovery', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders KES pricing cleanly on DiscoveryResourceCard without pills or leaking user data', () => {
    const paidCard: CatalogueResourceItemDto = {
      ...baseItem,
      qualityLabel: 'PREMIUM',
      commerce: {
        isPaid: true,
        isPurchasable: true,
        pricingStatus: 'PAID_AVAILABLE',
        currencyCode: 'KES',
        priceMinor: '30000',
        productId: 'prod-1',
        offerId: 'offer-1',
      },
    };

    const { container } = render(<DiscoveryResourceCard resource={paidCard} />);
    const priceLabel = screen.getByTestId('resource-pricing-label');
    expect(priceLabel.textContent).toBe('KES 300');
    expect(priceLabel.className).toContain('font-mono-tabular');
    expect(container.innerHTML).not.toContain('rounded-full');
    expect(container.innerHTML).not.toContain('border-l-4');
  });

  it('never labels PREMIUM resources with missing commerce metadata as Free on cards or detail views', () => {
    const premiumMissingCommerce: CatalogueResourceItemDto = {
      ...baseItem,
      qualityLabel: 'PREMIUM',
      commerce: undefined,
    };

    render(<DiscoveryResourceCard resource={premiumMissingCommerce} />);
    expect(screen.getByTestId('resource-pricing-label').textContent).toBe(
      'Purchase unavailable',
    );
    expect(screen.queryByText(/^Free$/)).toBeNull();
  });

  it('renders Buy with M-Pesa link on ResourceDetailShell for PAID_AVAILABLE and blocks link on PAID_UNAVAILABLE', () => {
    const purchasableDetail: CatalogueResourceDetailDto = {
      ...baseDetail,
      commerce: {
        isPaid: true,
        isPurchasable: true,
        pricingStatus: 'PAID_AVAILABLE',
        currencyCode: 'KES',
        priceMinor: '150000',
        productId: 'prod-1',
        offerId: 'offer-123',
      },
    };

    const { rerender } = render(<ResourceDetailShell resource={purchasableDetail} />);
    expect(screen.getByTestId('resource-detail-price').textContent).toBe('KES 1,500');

    const buyLink = screen.getByTestId('buy-with-mpesa-link');
    expect(buyLink.getAttribute('href')).toBe(
      `/checkout?resourceId=${baseDetail.id}&offerId=offer-123&resourceSlug=${baseDetail.slug}&country=ke`,
    );

    const unavailableDetail: CatalogueResourceDetailDto = {
      ...baseDetail,
      commerce: {
        isPaid: true,
        isPurchasable: false,
        pricingStatus: 'PAID_UNAVAILABLE',
        currencyCode: null,
        priceMinor: null,
        productId: 'prod-1',
        offerId: null,
      },
    };

    rerender(<ResourceDetailShell resource={unavailableDetail} />);
    expect(screen.getByTestId('purchase-unavailable-notice')).toBeDefined();
    expect(screen.queryByTestId('buy-with-mpesa-link')).toBeNull();
  });

  it('triggers purchase recovery ONLY for 403 PREMIUM_RESOURCE_LOCKED and keeps generic 403s in error notice', async () => {
    const requestSpy = vi
      .spyOn(browserApiClient, 'request')
      .mockRejectedValueOnce(
        new ApiClientError({
          status: 403,
          code: 'CSRF_TOKEN_INVALID',
          message: 'Security token validation failed.',
        }),
      );

    const { rerender } = render(
      <DownloadButton
        resourceId={baseDetail.id}
        fileId="file-1"
        filename="physics-notes.pdf"
        qualityLabel="PREMIUM"
        resourceSlug={baseDetail.slug}
        commerce={{
          isPaid: true,
          isPurchasable: true,
          pricingStatus: 'PAID_AVAILABLE',
          currencyCode: 'KES',
          priceMinor: '25000',
          productId: 'prod-1',
          offerId: 'offer-1',
        }}
      />,
    );

    fireEvent.click(screen.getByTestId('download-button-file-1'));

    await waitFor(() => {
      expect(screen.getByTestId('download-error-notice')).toBeDefined();
      expect(screen.queryByTestId('premium-locked-notice')).toBeNull();
    });

    requestSpy.mockRejectedValueOnce(
      new ApiClientError({
        status: 403,
        code: 'PREMIUM_RESOURCE_LOCKED',
        message: 'Purchase or entitlement required.',
      }),
    );

    rerender(
      <DownloadButton
        resourceId={baseDetail.id}
        fileId="file-1"
        filename="physics-notes.pdf"
        qualityLabel="PREMIUM"
        resourceSlug={baseDetail.slug}
        commerce={{
          isPaid: true,
          isPurchasable: true,
          pricingStatus: 'PAID_AVAILABLE',
          currencyCode: 'KES',
          priceMinor: '25000',
          productId: 'prod-1',
          offerId: 'offer-1',
        }}
      />,
    );

    fireEvent.click(screen.getByTestId('download-button-file-1'));

    await waitFor(() => {
      expect(screen.getByTestId('premium-locked-notice')).toBeDefined();
      const buyLink = screen.getByTestId('premium-locked-buy-link');
      expect(buyLink.getAttribute('href')).toBe(
        `/checkout?resourceId=${baseDetail.id}&offerId=offer-1&resourceSlug=${baseDetail.slug}&country=ke`,
      );
      expect(screen.queryByTestId('download-error-notice')).toBeNull();
    });
  });

  it('never generates a checkout link inside DownloadButton when PAID_UNAVAILABLE receives PREMIUM_RESOURCE_LOCKED', async () => {
    vi.spyOn(browserApiClient, 'request').mockRejectedValueOnce(
      new ApiClientError({
        status: 403,
        code: 'PREMIUM_RESOURCE_LOCKED',
        message: 'Purchase or entitlement required.',
      }),
    );

    render(
      <DownloadButton
        resourceId={baseDetail.id}
        fileId="file-1"
        filename="physics-notes.pdf"
        qualityLabel="PREMIUM"
        commerce={{
          isPaid: true,
          isPurchasable: false,
          pricingStatus: 'PAID_UNAVAILABLE',
          currencyCode: null,
          priceMinor: null,
          productId: 'prod-1',
          offerId: null,
        }}
      />,
    );

    fireEvent.click(screen.getByTestId('download-button-file-1'));

    await waitFor(() => {
      const notice = screen.getByTestId('premium-locked-notice');
      expect(notice.textContent).toContain('currently unavailable for purchase');
      expect(screen.queryByTestId('premium-locked-buy-link')).toBeNull();
    });
  });
});
