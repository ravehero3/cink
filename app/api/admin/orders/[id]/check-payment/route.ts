import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { fetchGopayPaymentStatus } from '@/lib/gopay';
import { reconcileOrderWithGopayPayment } from '@/lib/gopay-payment-reconcile';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getServerSession(authOptions);

    if (!session || session.user?.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const order = await prisma.order.findUnique({
      where: { id: params.id },
    });

    if (!order) {
      return NextResponse.json({ error: 'Objednávka nenalezena' }, { status: 404 });
    }

    if (!order.paymentId) {
      return NextResponse.json(
        { error: 'Objednávka nemá přiřazené ID platby v GoPay' },
        { status: 400 }
      );
    }

    if (!process.env.GOPAY_CLIENT_ID || !process.env.GOPAY_CLIENT_SECRET) {
      return NextResponse.json(
        { error: 'GoPay není nakonfigurováno' },
        { status: 500 }
      );
    }

    const gopayResult = await fetchGopayPaymentStatus(order.paymentId);
    if (!gopayResult.ok) {
      console.error('GoPay status check failed:', gopayResult.status, gopayResult.error);
      return NextResponse.json(
        { error: 'Nepodařilo se získat status platby z GoPay' },
        { status: 500 }
      );
    }

    const reconcile = await reconcileOrderWithGopayPayment(order.id, gopayResult.data, {
      triggerSideEffects: true,
    });

    if (reconcile.kind === 'missing') {
      return NextResponse.json({ error: 'Objednávka nenalezena' }, { status: 404 });
    }
    if (reconcile.kind !== 'updated') {
      return NextResponse.json(
        { error: `Platba v GoPay neodpovídá údajům objednávky (${reconcile.kind})` },
        { status: 409 }
      );
    }

    return NextResponse.json({
      success: true,
      gopayState: reconcile.gopayState,
      paymentStatus: reconcile.paymentStatus,
      orderStatus: reconcile.orderStatus,
      message: `Status platby aktualizován: ${reconcile.gopayState}`,
    });
  } catch (error) {
    console.error('Error checking payment status:', error);
    return NextResponse.json(
      { error: 'Došlo k chybě při kontrole stavu platby' },
      { status: 500 }
    );
  }
}
