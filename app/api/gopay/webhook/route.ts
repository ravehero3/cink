import { NextRequest, NextResponse } from 'next/server';
import { prisma, withRetry } from '@/lib/prisma';
import { fetchGopayPaymentStatus } from '@/lib/gopay';
import {
  reconcileOrderWithGopayPayment,
  validateGopayPaymentMatch,
} from '@/lib/gopay-payment-reconcile';

export const dynamic = 'force-dynamic';

/**
 * Process a GoPay HTTP notification securely.
 * NEVER trusts client-provided state, order_number, or amount.
 * Always queries GoPay's API for authoritative payment details.
 */
async function handleGopayNotification(rawPaymentId: string | null | undefined) {
  const paymentId = rawPaymentId ? String(rawPaymentId).trim() : '';
  if (!paymentId || !/^\d+$/.test(paymentId)) {
    return NextResponse.json({ error: 'Valid numeric payment id is required' }, { status: 400 });
  }

  const gopayResult = await fetchGopayPaymentStatus(paymentId);
  if (!gopayResult.ok) {
    console.error(`[GOPAY-WEBHOOK] Rejected unverified paymentId=${paymentId}:`, gopayResult.status, gopayResult.error);
    return NextResponse.json(
      { error: 'Payment could not be verified with GoPay' },
      { status: gopayResult.status === 404 ? 404 : 403 }
    );
  }

  const paymentData = gopayResult.data;
  const orderNumber = paymentData.order_number;
  const gopayState = paymentData.state;

  if (!orderNumber || !gopayState) {
    return NextResponse.json({ error: 'GoPay payment missing order_number or state' }, { status: 400 });
  }

  const order = await withRetry(() =>
    prisma.order.findUnique({ where: { orderNumber } })
  );

  if (!order) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  }

  const precheck = validateGopayPaymentMatch(order, paymentData);
  if (!precheck.ok) {
    console.error(`[GOPAY-WEBHOOK] ${precheck.kind} for order ${orderNumber}:`, {
      expectedPaymentId: order.paymentId,
      gotPaymentId: paymentData.id,
      expectedAmount: Math.round(Number(order.totalPrice) * 100),
      gotAmount: paymentData.amount,
      gotCurrency: paymentData.currency,
    });
    return NextResponse.json(
      { error: precheck.kind === 'amount_mismatch' ? 'Payment amount or currency mismatch' : 'Payment ID mismatch' },
      { status: 400 }
    );
  }

  const result = await reconcileOrderWithGopayPayment(order.id, paymentData, {
    triggerSideEffects: true,
  });

  if (result.kind === 'missing') {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  }
  if (result.kind === 'payment_mismatch' || result.kind === 'missing_fields') {
    return NextResponse.json({ error: 'Payment ID mismatch' }, { status: 400 });
  }
  if (result.kind === 'amount_mismatch') {
    return NextResponse.json({ error: 'Payment amount or currency mismatch' }, { status: 400 });
  }

  return NextResponse.json({ success: true, verifiedState: gopayState }, { status: 200 });
}

// GoPay HTTP notifications are sent as GET ?id=<paymentId>
export async function GET(request: NextRequest) {
  try {
    const id = request.nextUrl.searchParams.get('id');
    return await handleGopayNotification(id);
  } catch (error) {
    console.error('GoPay webhook GET error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const queryId = request.nextUrl.searchParams.get('id');
    const body = await request.json().catch(() => ({}));
    return await handleGopayNotification(queryId || body?.id);
  } catch (error) {
    console.error('GoPay webhook POST error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
