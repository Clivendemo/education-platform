import 'server-only';

import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import React from 'react';
import { LearnerDashboardNav } from '@/components/dashboard/learner-dashboard-nav';
import { LearnerOrderDetailShell } from '@/components/dashboard/learner-order-detail-shell';
import { getServerAuthenticatedUser } from '@/lib/auth/server-auth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Order Details | ElimuPin',
  description:
    'Inspect M-Pesa payment verification, receipt status, purchased items, and resource entitlement access for your order.',
  robots: {
    index: false,
    follow: false,
  },
};

function buildReturnPath(
  basePath: string,
  rawSearchParams?: Record<string, string | string[] | undefined>,
): string {
  if (!rawSearchParams) {
    return basePath;
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(rawSearchParams)) {
    if (typeof value === 'string') {
      params.append(key, value);
    } else if (Array.isArray(value)) {
      for (const entry of value) {
        params.append(key, entry);
      }
    }
  }
  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}

interface OrderDetailPageProps {
  params: Promise<{ orderId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function LearnerOrderDetailPage({
  params,
  searchParams,
}: OrderDetailPageProps) {
  const { orderId } = await params;
  const user = await getServerAuthenticatedUser();
  if (!user) {
    const resolvedSearchParams = searchParams ? await searchParams : undefined;
    const basePath = `/dashboard/orders/${encodeURIComponent(orderId)}`;
    const returnPath = buildReturnPath(basePath, resolvedSearchParams);
    redirect(`/login?next=${encodeURIComponent(returnPath)}`);
    return null;
  }

  return (
    <>
      <LearnerDashboardNav activeSection="orders" />
      <LearnerOrderDetailShell orderId={orderId} />
    </>
  );
}
