import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma, withRetry } from '@/lib/prisma';
import {
  createPaymentCreationClaim,
  getExistingPaymentAction,
  readPaymentCreationClaim,
  restorePaymentDataFromClaim,
} from '@/lib/gopay-payment-attempt';
import {
  fetchGopayPaymentStatus,
  getGopayAccessToken,
  getGopayBaseUrl,
} from '@/lib/gopay';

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

    if (order.paymentStatus === 'PAID' || order.status === 'PAID') {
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

    const accessToken = await getGopayAccessToken(gopayBaseUrl);
    if (!accessToken) {
      logError(errorId, 'Failed to obtain GoPay access token');
      return NextResponse.json(
        { error: 'Chyba autorizace platební brány. Zkuste to prosím později.', errorId },
        { status: 500 }
      );
    }

    const claimId = randomUUID();
    const claimStartedAt = new Date().toISOString();

    // Lock the order row and persist a claim before the payment-creation POST.
    const attempt = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${order.id} FOR UPDATE`;

      const currentOrder = await tx.order.findUnique({ where: { id: order.id } });
      if (!currentOrder) {
        return { kind: 'missing' as const };
      }

      if (currentOrder.paymentStatus === 'PAID' || currentOrder.status === 'PAID') {
        return { kind: 'paid' as const };
      }

      if (
        (currentOrder.paymentStatus !== 'PENDING' && currentOrder.paymentStatus !== 'FAILED') ||
        (currentOrder.status !== 'PENDING' && currentOrder.status !== 'CANCELLED')
      ) {
        return { kind: 'blocked' as const };
      }

      if (readPaymentCreationClaim(currentOrder.gopayData)) {
        return { kind: 'in_progress' as const };
      }

      const numericAmount = Number(currentOrder.totalPrice);
      if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        return { kind: 'invalid_amount' as const };
      }

      const amountHaleru = Math.round(numericAmount * 100);
      const [firstName, ...lastNameParts] = (currentOrder.customerName || '').split(' ');
      const lastName = lastNameParts.join(' ') || firstName || 'Customer';
      const orderItems = Array.isArray(currentOrder.items) ? (currentOrder.items as any[]) : [];
      const itemsList = orderItems.map((item: any) => ({
        type: 'ITEM',
        name: `${item.name || 'Produkt'}${item.size ? ` (${item.size})` : ''}`,
        amount: Math.round((Number(item.price) || 0) * (Number(item.quantity) || 1) * 100),
        count: Number(item.quantity) || 1,
      }));

      const itemsSum = itemsList.reduce((acc, item) => acc + item.amount, 0);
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
            email: currentOrder.customerEmail || '',
            phone_number: currentOrder.customerPhone || '',
          },
        },
        target: {
          type: 'ACCOUNT',
          goid: parseInt(process.env.GOPAY_GOID!, 10),
        },
        amount: amountHaleru,
        currency: 'CZK',
        order_number: currentOrder.orderNumber,
        order_description: `Objednávka ${currentOrder.orderNumber}`,
        items: itemsList,
        callback: {
          return_url: `${baseUrl}/potvrzeni/${currentOrder.orderNumber}?token=${encodeURIComponent(currentOrder.securityToken)}`,
          notification_url: `${baseUrl}/api/gopay/webhook`,
        },
        lang: 'CS',
      };

      let previousData = currentOrder.gopayData;
      if (currentOrder.paymentId) {
        const statusResult = await fetchGopayPaymentStatus(
          currentOrder.paymentId,
          accessToken
        );

        if (!statusResult.ok) {
          logError(errorId, 'Unable to verify existing GoPay payment', {
            orderNumber: currentOrder.orderNumber,
            status: statusResult.status,
          });
          return { kind: 'verification_failed' as const };
        }

        const previousPayment = statusResult.data;
        if (
          String(previousPayment.id) !== String(currentOrder.paymentId) ||
          previousPayment.order_number !== currentOrder.orderNumber ||
          Number(previousPayment.amount) !== amountHaleru ||
          previousPayment.currency !== 'CZK'
        ) {
          logError(errorId, 'Existing GoPay payment does not match order', {
            orderNumber: currentOrder.orderNumber,
            paymentId: currentOrder.paymentId,
          });
          return { kind: 'verification_failed' as const };
        }

        const paymentAction = getExistingPaymentAction(previousPayment.state);
        if (paymentAction === 'reuse') {
          if (!previousPayment.gw_url) {
            return { kind: 'gateway_url_unavailable' as const };
          }

          if (currentOrder.paymentStatus !== 'PENDING' || currentOrder.status === 'CANCELLED') {
            await tx.order.update({
              where: { id: currentOrder.id },
              data: {
                paymentStatus: 'PENDING',
                status: currentOrder.status === 'CANCELLED' ? 'PENDING' : currentOrder.status,
                gopayData: JSON.parse(JSON.stringify(previousPayment)) as Prisma.InputJsonValue,
              },
            });
          }

          return {
            kind: 'reuse' as const,
            paymentId: currentOrder.paymentId,
            gatewayUrl: previousPayment.gw_url,
          };
        }

        if (paymentAction === 'paid') {
          return { kind: 'paid' as const };
        }

        if (paymentAction !== 'retry') {
          return { kind: 'payment_not_terminal' as const };
        }

        previousData = JSON.parse(JSON.stringify(previousPayment)) as Prisma.JsonValue;
      } else if (currentOrder.paymentStatus !== 'PENDING' || currentOrder.status !== 'PENDING') {
        return { kind: 'payment_not_terminal' as const };
      }

      await tx.order.update({
        where: { id: currentOrder.id },
        data: {
          gopayData: createPaymentCreationClaim(previousData, claimId, claimStartedAt),
        },
      });

      return {
        kind: 'create' as const,
        paymentData,
        orderId: currentOrder.id,
        orderNumber: currentOrder.orderNumber,
        previousPaymentId: currentOrder.paymentId,
      };
    }, { maxWait: 10_000, timeout: 30_000 });

    if (attempt.kind === 'missing') {
      return NextResponse.json({ error: 'Objednávka nenalezena', errorId }, { status: 404 });
    }
    if (attempt.kind === 'paid') {
      return NextResponse.json({ error: 'Tato objednávka je již zaplacena', errorId }, { status: 400 });
    }
    if (attempt.kind === 'blocked') {
      return NextResponse.json({ error: 'Tuto objednávku nyní nelze zaplatit', errorId }, { status: 400 });
    }
    if (attempt.kind === 'in_progress') {
      return NextResponse.json(
        { error: 'Vytvoření platby již probíhá. Zkuste to prosím za chvíli.', errorId },
        { status: 409 }
      );
    }
    if (attempt.kind === 'invalid_amount') {
      logError(errorId, 'Invalid order totalPrice in DB', { orderNumber, totalPrice: order.totalPrice });
      return NextResponse.json({ error: 'Neplatná částka objednávky', errorId }, { status: 400 });
    }
    if (attempt.kind === 'verification_failed' || attempt.kind === 'payment_not_terminal') {
      return NextResponse.json(
        { error: 'Stav předchozí platby nelze bezpečně ověřit. Kontaktujte podporu.', errorId },
        { status: 502 }
      );
    }
    if (attempt.kind === 'gateway_url_unavailable') {
      return NextResponse.json(
        { error: 'Odkaz na existující platbu není dostupný. Kontaktujte podporu.', errorId },
        { status: 502 }
      );
    }
    if (attempt.kind === 'reuse') {
      return NextResponse.json({
        paymentId: attempt.paymentId,
        gatewayUrl: attempt.gatewayUrl,
      });
    }

    logInfo('Creating GoPay payment from DB order', {
      orderNumber: attempt.orderNumber,
      amount: attempt.paymentData.amount,
      itemCount: attempt.paymentData.items.length,
    });

    const creation = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${attempt.orderId} FOR UPDATE`;
      const currentOrder = await tx.order.findUnique({ where: { id: attempt.orderId } });
      if (!currentOrder) {
        return { kind: 'missing' as const };
      }

      const currentClaim = readPaymentCreationClaim(currentOrder.gopayData);
      if (!currentClaim || currentClaim.claimId !== claimId) {
        return { kind: 'claim_lost' as const };
      }
      if (currentOrder.paymentStatus === 'PAID' || currentOrder.status === 'PAID') {
        return { kind: 'paid' as const };
      }
      if (
        (currentOrder.paymentStatus !== 'PENDING' && currentOrder.paymentStatus !== 'FAILED') ||
        (currentOrder.status !== 'PENDING' && currentOrder.status !== 'CANCELLED') ||
        currentOrder.paymentId !== attempt.previousPaymentId ||
        Math.round(Number(currentOrder.totalPrice) * 100) !== attempt.paymentData.amount
      ) {
        return { kind: 'claim_lost' as const };
      }

      const paymentResponse = await fetch(`${gopayBaseUrl}/payments/payment`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(attempt.paymentData),
        signal: AbortSignal.timeout(15_000),
      });

      if (!paymentResponse.ok) {
        const errorData = await paymentResponse.text().catch(() => '');
        logError(errorId, 'GoPay payment creation failed', {
          status: paymentResponse.status,
          response: errorData,
        });

        if (paymentResponse.status >= 400 && paymentResponse.status < 500) {
          const restoredData = restorePaymentDataFromClaim(currentOrder.gopayData, claimId);
          if (restoredData !== null) {
            await tx.order.update({
              where: { id: currentOrder.id },
              data: { gopayData: restoredData },
            });
          }
        }

        return {
          kind: 'provider_error' as const,
          status: paymentResponse.status,
        };
      }

      const payment = await paymentResponse.json();
      if (!payment || typeof payment !== 'object' || Array.isArray(payment)) {
        return { kind: 'invalid_response' as const };
      }

      const paymentId =
        typeof payment.id === 'number' || typeof payment.id === 'string'
          ? String(payment.id)
          : '';
      if (!/^\d+$/.test(paymentId)) {
        return { kind: 'invalid_response' as const };
      }

      const gatewayUrl = typeof payment.gw_url === 'string' ? payment.gw_url : '';
      const paymentJson = JSON.parse(JSON.stringify(payment)) as Prisma.InputJsonValue;

      await tx.order.update({
        where: { id: currentOrder.id },
        data: {
          paymentId,
          paymentStatus: 'PENDING',
          status: currentOrder.status === 'CANCELLED' ? 'PENDING' : currentOrder.status,
          gopayData: paymentJson,
        },
      });

      return {
        kind: 'created' as const,
        paymentId: payment.id,
        gatewayUrl,
      };
    }, { maxWait: 10_000, timeout: 30_000 });

    if (creation.kind === 'missing') {
      return NextResponse.json({ error: 'Objednávka nenalezena', errorId }, { status: 404 });
    }
    if (creation.kind === 'paid') {
      return NextResponse.json({ error: 'Tato objednávka je již zaplacena', errorId }, { status: 400 });
    }
    if (creation.kind === 'claim_lost') {
      return NextResponse.json(
        { error: 'Stav platby se změnil. Obnovte prosím stránku a zkuste to znovu.', errorId },
        { status: 409 }
      );
    }
    if (creation.kind === 'provider_error') {
      return NextResponse.json(
        {
          error: creation.status >= 500
            ? 'Výsledek platby nelze bezpečně ověřit. Kontaktujte podporu.'
            : 'Nepodařilo se vytvořit platbu v platební bráně. Zkuste to prosím znovu.',
          errorId,
        },
        { status: creation.status >= 500 ? 502 : 500 }
      );
    }
    if (creation.kind === 'invalid_response') {
      logError(errorId, 'GoPay returned an invalid payment response', { orderNumber: attempt.orderNumber });
      return NextResponse.json({ error: 'Neplatná odpověď z platební brány.', errorId }, { status: 502 });
    }
    if (!creation.gatewayUrl) {
      return NextResponse.json({ error: 'Neplatná odpověď z platební brány.', errorId }, { status: 502 });
    }

    return NextResponse.json({
      paymentId: creation.paymentId,
      gatewayUrl: creation.gatewayUrl,
    });
  } catch (error: any) {
    logError(errorId, 'Unexpected error in payment creation', { message: error?.message });
    return NextResponse.json(
      { error: 'Došlo k neočekávané chybě. Zkuste to prosím znovu.', errorId },
      { status: 500 }
    );
  }
}
