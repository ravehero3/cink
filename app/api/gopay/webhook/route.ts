import { NextRequest, NextResponse } from 'next/server';
import { prisma, withRetry } from '@/lib/prisma';
import { sendPaymentSuccessEmail } from '@/lib/email';
import { fetchGopayPaymentStatus } from '@/lib/gopay';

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
  const gopayAmount = Number(paymentData.amount);
  const gopayCurrency = paymentData.currency;

  if (!orderNumber || !gopayState) {
    return NextResponse.json({ error: 'GoPay payment missing order_number or state' }, { status: 400 });
  }

  const order = await withRetry(() =>
    prisma.order.findUnique({ where: { orderNumber } })
  );

  if (!order) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  }

  // If this order already has a bound GoPay paymentId, verify it matches
  if (order.paymentId && String(order.paymentId) !== String(paymentData.id)) {
    console.error(
      `[GOPAY-WEBHOOK] paymentId mismatch for order ${orderNumber}: expected ${order.paymentId}, got ${paymentData.id}`
    );
    return NextResponse.json({ error: 'Payment ID mismatch' }, { status: 400 });
  }

  const expectedAmountHaleru = Math.round(Number(order.totalPrice) * 100);
  if (gopayCurrency !== 'CZK' || Math.abs(gopayAmount - expectedAmountHaleru) > 100) {
    console.error(
      `[GOPAY-WEBHOOK] Amount/currency mismatch for order ${orderNumber}: expected ${expectedAmountHaleru} CZK, got ${gopayAmount} ${gopayCurrency}`
    );
    return NextResponse.json({ error: 'Payment amount or currency mismatch' }, { status: 400 });
  }

  const updateResult = await withRetry(() =>
    prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${order.id} FOR UPDATE`;
      const currentOrder = await tx.order.findUnique({ where: { id: order.id } });
      if (!currentOrder) {
        return { kind: 'missing' as const };
      }

      if (
        currentOrder.paymentId &&
        String(currentOrder.paymentId) !== String(paymentData.id)
      ) {
        return { kind: 'payment_mismatch' as const };
      }

      const currentExpectedAmountHaleru = Math.round(Number(currentOrder.totalPrice) * 100);
      if (
        gopayCurrency !== 'CZK' ||
        Math.abs(gopayAmount - currentExpectedAmountHaleru) > 100
      ) {
        return { kind: 'amount_mismatch' as const };
      }

      const wasAlreadyPaid = currentOrder.paymentStatus === 'PAID';
      let newPaymentStatus = currentOrder.paymentStatus;
      let newOrderStatus = currentOrder.status;

      switch (gopayState) {
        case 'PAID':
          newPaymentStatus = 'PAID';
          if (currentOrder.status === 'PENDING') {
            newOrderStatus = 'PAID';
          }
          break;
        case 'CANCELED':
        case 'TIMEOUTED':
          if (!wasAlreadyPaid) {
            newPaymentStatus = 'FAILED';
            if (currentOrder.status === 'PENDING') {
              newOrderStatus = 'CANCELLED';
            }
          }
          break;
        case 'REFUNDED':
          newPaymentStatus = 'REFUNDED';
          break;
      }

      await tx.order.update({
        where: { id: currentOrder.id },
        data: {
          paymentStatus: newPaymentStatus,
          status: newOrderStatus,
          paymentId: String(paymentData.id),
          gopayData: paymentData as any,
          updatedAt: new Date(),
        },
      });

      return { kind: 'updated' as const, order: currentOrder, wasAlreadyPaid };
    })
  );

  if (updateResult.kind === 'missing') {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  }
  if (updateResult.kind === 'payment_mismatch') {
    return NextResponse.json({ error: 'Payment ID mismatch' }, { status: 400 });
  }
  if (updateResult.kind === 'amount_mismatch') {
    return NextResponse.json({ error: 'Payment amount or currency mismatch' }, { status: 400 });
  }

  const currentOrder = updateResult.order;
  const wasAlreadyPaid = updateResult.wasAlreadyPaid;

  if (gopayState === 'PAID' && !wasAlreadyPaid) {
    try {
      const items = (currentOrder.items as any[]) || [];
      await sendPaymentSuccessEmail({
        orderNumber: currentOrder.orderNumber,
        customerName: currentOrder.customerName,
        customerEmail: currentOrder.customerEmail,
        items: items.map((item: any) => ({
          name: item.name,
          size: item.size,
          quantity: item.quantity,
          price: item.price,
          image: item.image,
          slug: item.slug,
        })),
        totalPrice: Number(currentOrder.totalPrice),
        shippingMethod: currentOrder.shippingMethod,
        zasilkovnaName: currentOrder.zasilkovnaName || undefined,
      });
      try {
        const { enrollInTrigger, cancelTriggerEnrollments } = await import('@/lib/journeys');
        await cancelTriggerEnrollments('CART_ABANDONED', currentOrder.customerEmail);
        await cancelTriggerEnrollments('ORDER_CREATED', currentOrder.customerEmail);
        await enrollInTrigger(
          'ORDER_PAID',
          currentOrder.customerEmail,
          {
            orderNumber: currentOrder.orderNumber,
            items,
            totalPrice: Number(currentOrder.totalPrice),
          },
          currentOrder.customerName
        );
      } catch (journeyError) {
        console.error('Failed to enroll post-purchase journey:', journeyError);
      }
    } catch (emailError) {
      console.error('Failed to send payment success email:', emailError);
    }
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
