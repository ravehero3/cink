import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import {
  fetchGopayPaymentStatus,
  getGopayAccessToken,
  getGopayBaseUrl,
} from '@/lib/gopay';
import { reconcileOrderWithGopayPayment } from '@/lib/gopay-payment-reconcile';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(_request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || session.user?.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!process.env.GOPAY_CLIENT_ID || !process.env.GOPAY_CLIENT_SECRET) {
      return NextResponse.json({ error: 'GoPay není nakonfigurováno' }, { status: 500 });
    }

    const accessToken = await getGopayAccessToken(getGopayBaseUrl());
    if (!accessToken) {
      return NextResponse.json({ error: 'Nepodařilo se autorizovat u GoPay' }, { status: 500 });
    }

    // Find all orders with paymentId whose paymentStatus is still PENDING or FAILED
    const pendingOrders = await prisma.order.findMany({
      where: {
        paymentId: { not: null },
        paymentStatus: { in: ['PENDING', 'FAILED'] },
      },
      select: { id: true, orderNumber: true, paymentId: true, paymentStatus: true, status: true },
    });

    const results: Array<{
      orderNumber: string;
      paymentId: string;
      before: string;
      after: string;
      gopayState: string;
      updated: boolean;
      error?: string;
    }> = [];

    for (const order of pendingOrders) {
      if (!order.paymentId) continue;
      try {
        const gopayResult = await fetchGopayPaymentStatus(order.paymentId, accessToken);
        if (!gopayResult.ok) {
          results.push({
            orderNumber: order.orderNumber,
            paymentId: order.paymentId,
            before: order.paymentStatus,
            after: order.paymentStatus,
            gopayState: 'ERROR',
            updated: false,
            error: `HTTP ${gopayResult.status}`,
          });
          continue;
        }

        const reconcile = await reconcileOrderWithGopayPayment(order.id, gopayResult.data, {
          triggerSideEffects: true,
        });

        if (reconcile.kind !== 'updated') {
          results.push({
            orderNumber: order.orderNumber,
            paymentId: order.paymentId,
            before: order.paymentStatus,
            after: order.paymentStatus,
            gopayState: gopayResult.data.state || 'UNKNOWN',
            updated: false,
            error: reconcile.kind,
          });
          continue;
        }

        results.push({
          orderNumber: order.orderNumber,
          paymentId: order.paymentId,
          before: order.paymentStatus,
          after: reconcile.paymentStatus,
          gopayState: reconcile.gopayState,
          updated: reconcile.changed,
        });
      } catch (err) {
        results.push({
          orderNumber: order.orderNumber,
          paymentId: order.paymentId ?? '',
          before: order.paymentStatus,
          after: order.paymentStatus,
          gopayState: 'ERROR',
          updated: false,
          error: String(err),
        });
      }
    }

    const updated = results.filter(r => r.updated).length;
    const paid = results.filter(r => r.after === 'PAID').length;

    return NextResponse.json({ success: true, total: pendingOrders.length, updated, paid, results });
  } catch (error) {
    console.error('Bulk payment sync error:', error);
    return NextResponse.json({ error: 'Chyba při synchronizaci plateb' }, { status: 500 });
  }
}
