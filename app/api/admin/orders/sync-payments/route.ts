import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function getGopayAccessToken(gopayBaseUrl: string): Promise<string | null> {
  const auth = Buffer.from(`${process.env.GOPAY_CLIENT_ID}:${process.env.GOPAY_CLIENT_SECRET}`).toString('base64');
  try {
    const tokenResponse = await fetch(`${gopayBaseUrl}/oauth2/token`, {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials&scope=payment-all',
    });
    if (!tokenResponse.ok) return null;
    const tokenData = await tokenResponse.json();
    return tokenData.access_token || null;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || session.user?.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!process.env.GOPAY_CLIENT_ID || !process.env.GOPAY_CLIENT_SECRET) {
      return NextResponse.json({ error: 'GoPay není nakonfigurováno' }, { status: 500 });
    }

    const isProduction = process.env.GOPAY_ENVIRONMENT === 'production';
    const gopayBaseUrl = isProduction
      ? 'https://gate.gopay.cz/api'
      : 'https://gw.sandbox.gopay.com/api';

    const accessToken = await getGopayAccessToken(gopayBaseUrl);
    if (!accessToken) {
      return NextResponse.json({ error: 'Nepodařilo se autorizovat u GoPay' }, { status: 500 });
    }

    // Find all orders with paymentId that are still PENDING or have PENDING paymentStatus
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
        const statusResponse = await fetch(`${gopayBaseUrl}/payments/payment/${order.paymentId}`, {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
        });

        if (!statusResponse.ok) {
          results.push({ orderNumber: order.orderNumber, paymentId: order.paymentId, before: order.paymentStatus, after: order.paymentStatus, gopayState: 'ERROR', updated: false, error: `HTTP ${statusResponse.status}` });
          continue;
        }

        const paymentData = await statusResponse.json();
        const gopayState: string = paymentData.state;

        let newPaymentStatus = order.paymentStatus;
        let newOrderStatus = order.status;

        switch (gopayState) {
          case 'PAID':
            newPaymentStatus = 'PAID';
            if (order.status === 'PENDING') newOrderStatus = 'PAID';
            break;
          case 'CANCELED':
          case 'TIMEOUTED':
            newPaymentStatus = 'FAILED';
            if (order.status === 'PENDING') newOrderStatus = 'CANCELLED';
            break;
          case 'REFUNDED':
            newPaymentStatus = 'REFUNDED';
            break;
          case 'CREATED':
          case 'PAYMENT_METHOD_CHOSEN':
            newPaymentStatus = 'PENDING';
            break;
        }

        const statusChanged = newPaymentStatus !== order.paymentStatus || newOrderStatus !== order.status;
        let changed = false;

        if (statusChanged) {
          const updateResult = await prisma.order.updateMany({
            where: { id: order.id, paymentId: order.paymentId },
            data: { paymentStatus: newPaymentStatus, status: newOrderStatus, gopayData: paymentData, updatedAt: new Date() },
          });
          changed = updateResult.count > 0;
          if (!changed) {
            newPaymentStatus = order.paymentStatus;
            newOrderStatus = order.status;
          }

          // If newly PAID, trigger journey enrollment
          if (changed && gopayState === 'PAID' && order.paymentStatus !== 'PAID') {
            try {
              const { enrollInTrigger, cancelTriggerEnrollments } = await import('@/lib/journeys');
              const fullOrder = await prisma.order.findUnique({ where: { id: order.id } });
              if (fullOrder) {
                await cancelTriggerEnrollments('CART_ABANDONED', fullOrder.customerEmail);
                await cancelTriggerEnrollments('ORDER_CREATED', fullOrder.customerEmail);
                await enrollInTrigger('ORDER_PAID', fullOrder.customerEmail, {
                  orderNumber: fullOrder.orderNumber,
                  items: (fullOrder.items as unknown[]) || [],
                  totalPrice: Number(fullOrder.totalPrice),
                }, fullOrder.customerName);
              }
            } catch (journeyError) {
              console.error('Journey enrollment after sync failed:', journeyError);
            }
          }
        }

        results.push({ orderNumber: order.orderNumber, paymentId: order.paymentId, before: order.paymentStatus, after: newPaymentStatus, gopayState, updated: changed });
      } catch (err) {
        results.push({ orderNumber: order.orderNumber, paymentId: order.paymentId ?? '', before: order.paymentStatus, after: order.paymentStatus, gopayState: 'ERROR', updated: false, error: String(err) });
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
