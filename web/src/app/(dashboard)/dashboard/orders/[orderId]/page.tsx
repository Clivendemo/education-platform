import React from 'react';
import { ProtectedLearnerOrderDetail } from '@/components/dashboard/learner-order-detail-shell';

interface OrderDetailPageProps {
  params: Promise<{ orderId: string }>;
}

export default async function LearnerOrderDetailPage({
  params,
}: OrderDetailPageProps) {
  const { orderId } = await params;
  return <ProtectedLearnerOrderDetail orderId={orderId} />;
}
