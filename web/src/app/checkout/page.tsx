import type { Metadata } from 'next';
import React, { Suspense } from 'react';
import {
  CheckoutPageSkeleton,
  CheckoutShell,
} from '@/components/checkout/checkout-shell';

export const metadata: Metadata = {
  title: 'Checkout — ElimuPin',
  description: 'Verify your educator account and resource checkout link before M-Pesa payment.',
};

export default function CheckoutPage() {
  return (
    <Suspense fallback={<CheckoutPageSkeleton />}>
      <CheckoutShell />
    </Suspense>
  );
}
