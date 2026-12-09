import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma, withRetry } from '@/lib/prisma';
import { getGopayAccessToken, getGopayBaseUrl } from '@/lib/gopay';

function generateErrorId(): string {
  return `PAY-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

function logError(errorId: string, message: string, data?: any): void {
  const timestamp = new Date().toISOString();
  console.error(`[${timestamp}] [${errorId}] ${message}`, data !== undefined ? JSON.stringify(data, null, 2) : '');
}

function logInfo(message: string, data?: any): void {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] [GOPAY-PAYMENT] ${message}`, data !== undefined ? JSON.stringify(data, null, 2) : '');
}

export async function POST(request: NextRequest) {
  const errorId = generateErrorId();

  try {
    logInfo('GoPay payment creation started', { errorId });

    let body: any;
    try {
      body = await request.json();
    } catch (parseError) {
      logError(errorId, 'Failed to parse request body', parseError);
      return NextResponse.json({ error: 'Neplatná data platby', errorId }, { status: 400 });
    }

    const { orderNumber, securityToken } = body;

    if (!orderNumber || typeof orderNumber !== 'string') {
      return NextResponse.json({ error: 'Chybí číslo objednávky', errorId }, { status: 400 });
    }

    // Fetch authoritative order from DB (NEVER trust client-supplied amount or items)
    const order = await withRetry(() =>
      prisma.order.findUnique({ where: { orderNumber } })
    );

    if (!order) {
      return NextResponse.json({ error: 'Objednávka nenalezena', errorId }, { status: 404 });
    }

    const session = await getServerSession(authOptions).catch(() => null);
    const isAdmin = session?.user?.role === 'ADMIN';
    const isOwner = Boolean(session?.user?.id && order.userId === session.user.id);
    const hasValidToken = Boolean(securityToken && securityToken === order.securityToken);

    if (!isAdmin && !isOwner && !hasValidToken) {
      logError(errorId, 'Unauthorized payment creation attempt', { orderNumber });
      return NextResponse.json({ error: 'Nemáte oprávnění k zaplacení této objednávky', errorId }, { status: 403 });
    }

    if (order.paymentStatus === 'PAID') {
      return NextResponse.json({ error: 'Tato objednávka je již zaplacena', errorId }, { status: 400 });
    }

    const numericAmount = Number(order.totalPrice);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      logError(errorId, 'Invalid order totalPrice in DB', { orderNumber, totalPrice: order.totalPrice });
      return NextResponse.json({ error: 'Neplatná částka objednávky', errorId }, { status: 400 });
    }

    if (!process.env.GOPAY_GOID || !process.env.GOPAY_CLIENT_ID || !process.env.GOPAY_CLIENT_SECRET) {
      logError(errorId, 'GoPay not configured');
      return NextResponse.json(
        { error: 'Platební brána není nakonfigurována. Kontaktujte podporu.', errorId },
        { status: 500 }
      );
    }

    const host = request.headers.get('host') || '';
    const protocol = host.includes('localhost') ? 'http' : 'https';
    const baseUrl = process.env.NEXTAUTH_URL || `${protocol}://${host}`;
    const gopayBaseUrl = getGopayBaseUrl();

    const access_token = await getGopayAccessToken(gopayBaseUrl);
    if (!access_token) {
      logError(errorId, 'Failed to obtain GoPay access token');
      return NextResponse.json(
        { error: 'Chyba autorizace platební brány. Zkuste to prosím později.', errorId },
        { status: 500 }
      );
    }

    const [firstName, ...lastNameParts] = (order.customerName || '').split(' ');
    const lastName = lastNameParts.join(' ') || firstName || 'Customer';
    const orderItems = Array.isArray(order.items) ? (order.items as any[]) : [];

    const amountHaleru = Math.round(numericAmount * 100);
    const itemsList = orderItems.map((item: any) => ({
      type: 'ITEM',
      name: `${item.name || 'Produkt'}${item.size ? ` (${item.size})` : ''}`,
      amount: Math.round((Number(item.price) || 0) * (Number(item.quantity) || 1) * 100),
      count: Number(item.quantity) || 1,
    }));

    // Ensure GoPay items sum equals total amount (e.g. shipping or discount adjustments)
    const itemsSum = itemsList.reduce((acc, it) => acc + it.amount, 0);
    if (itemsSum !== amountHaleru) {
      const diff = amountHaleru - itemsSum;
      itemsList.push({
        type: diff >= 0 ? 'DELIVERY' : 'DISCOUNT',
        name: diff >= 0 ? 'Doprava' : 'Sleva',
        amount: diff,
        count: 1,
      });
    }

    const paymentData = {
      payer: {
        contact: {
          first_name: firstName || 'Customer',
          last_name: lastName,
          email: order.customerEmail || '',
          phone_number: order.customerPhone || '',
        },
      },
      target: {
        type: 'ACCOUNT',
        goid: parseInt(process.env.GOPAY_GOID!),
      },
      amount: amountHaleru,
      currency: 'CZK',
      order_number: order.orderNumber,
      order_description: `Objednávka ${order.orderNumber}`,
      items: itemsList,
      callback: {
        return_url: `${baseUrl}/potvrzeni/${order.orderNumber}?token=${encodeURIComponent(order.securityToken)}`,
        notification_url: `${baseUrl}/api/gopay/webhook`,
      },
      lang: 'CS',
    };

    logInfo('Creating GoPay payment from DB order', {
      orderNumber: order.orderNumber,
      amount: paymentData.amount,
      itemCount: paymentData.items.length,
    });

    const paymentResponse = await fetch(`${gopayBaseUrl}/payments/payment`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(paymentData),
    });

    if (!paymentResponse.ok) {
      const errorData = await paymentResponse.text().catch(() => '');
      logError(errorId, 'GoPay payment creation failed', {
        status: paymentResponse.status,
        response: errorData,
      });
      return NextResponse.json(
        { error: 'Nepodařilo se vytvořit platbu v platební bráně. Zkuste to prosím znovu.', errorId },
        { status: 500 }
      );
    }

    const payment = await paymentResponse.json();
    if (!payment.gw_url) {
      return NextResponse.json({ error: 'Neplatná odpověď z platební brány.', errorId }, { status: 500 });
    }

    await prisma.order.update({
      where: { orderNumber: order.orderNumber },
      data: { paymentId: String(payment.id) },
    });

    return NextResponse.json({
      paymentId: payment.id,
      gatewayUrl: payment.gw_url,
    });
  } catch (error: any) {
    logError(errorId, 'Unexpected error in payment creation', { message: error?.message });
    return NextResponse.json(
      { error: 'Došlo k neočekávané chybě. Zkuste to prosím znovu.', errorId },
      { status: 500 }
    );
  }
}
