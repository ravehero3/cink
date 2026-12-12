import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma, withRetry } from '@/lib/prisma';
import {
  createPaymentCreationClaim,
  getExistingPaymentAction,
  isRecoverableReservedClaim,
  markPaymentCreationSubmitted,
  readPaymentCreationClaim,
  restorePaymentDataFromClaim,
} from '@/lib/gopay-payment-attempt';
import { sendGopayPaymentSuccessEffects } from '@/lib/gopay-payment-success';
import {
  fetchGopayPaymentStatus,
  getGopayAccessToken,
  getGopayBaseUrl,
} from '@/lib/gopay';
import type { GopayPaymentStatus } from '@/lib/gopay';
import { checkRateLimit, getClientIp, rateLimitResponse } from '@/lib/rate-limit';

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
  const ip = getClientIp(request);
  const ipLimit = checkRateLimit(`gopay-create:ip:${ip}`, 15, 5 * 60 * 1000);
  if (!ipLimit.allowed) {
    return rateLimitResponse(
      'Příliš mnoho požadavků na platbu. Zkuste to prosím za chvíli.',
      ipLimit.retryAfterSeconds
    );
  }

  const errorId = generateErrorId();
  let providerRequestSubmitted = false;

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

    const orderLimit = checkRateLimit(`gopay-create:order:${orderNumber}`, 8, 5 * 60 * 1000);
    if (!orderLimit.allowed) {
      return rateLimitResponse(
        'Příliš mnoho pokusů o spuštění platby pro tuto objednávku. Zkuste to prosím za chvíli.',
        orderLimit.retryAfterSeconds
      );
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

    const observedPaymentId = order.paymentId;
    let verifiedPayment: GopayPaymentStatus | null = null;
    if (observedPaymentId) {
      const statusResult = await fetchGopayPaymentStatus(observedPaymentId, accessToken);
      if (!statusResult.ok) {
        logError(errorId, 'Unable to verify existing GoPay payment', {
          orderNumber: order.orderNumber,
          status: statusResult.status,
        });
        return NextResponse.json(
          { error: 'Stav předchozí platby nelze bezpečně ověřit. Kontaktujte podporu.', errorId },
          { status: 502 }
        );
      }

      verifiedPayment = statusResult.data;
      if (
        String(verifiedPayment.id) !== String(observedPaymentId) ||
        verifiedPayment.order_number !== order.orderNumber ||
        Number(verifiedPayment.amount) !== Math.round(numericAmount * 100) ||
        verifiedPayment.currency !== 'CZK'
      ) {
        logError(errorId, 'Existing GoPay payment does not match order', {
          orderNumber: order.orderNumber,
          paymentId: observedPaymentId,
        });
        return NextResponse.json(
          { error: 'Stav předchozí platby nelze bezpečně ověřit. Kontaktujte podporu.', errorId },
          { status: 502 }
        );
      }
    }

    const claimId = randomUUID();
    const claimStartedAt = new Date().toISOString();

    const attempt = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${order.id} FOR UPDATE`;

      const currentOrder = await tx.order.findUnique({ where: { id: order.id } });
      if (!currentOrder) {
        return { kind: 'missing' as const };
      }

      if (currentOrder.paymentStatus === 'PAID' || currentOrder.status === 'PAID') {
        return { kind: 'paid' as const, order: currentOrder, wasAlreadyPaid: true };
      }

      if (
        (currentOrder.paymentStatus !== 'PENDING' && currentOrder.paymentStatus !== 'FAILED') ||
        (currentOrder.status !== 'PENDING' && currentOrder.status !== 'CANCELLED')
      ) {
        return { kind: 'blocked' as const };
      }

      const previousClaim = readPaymentCreationClaim(currentOrder.gopayData);
      if (previousClaim) {
        if (!isRecoverableReservedClaim(previousClaim)) {
          return {
            kind: previousClaim.phase === 'reserved' ? 'in_progress' as const : 'ambiguous' as const,
          };
        }

        const restoredData = restorePaymentDataFromClaim(
          currentOrder.gopayData,
          previousClaim.claimId
        );
        if (restoredData === null) {
          return { kind: 'ambiguous' as const };
        }

        await tx.order.update({
          where: { id: currentOrder.id },
          data: { gopayData: restoredData },
        });
        currentOrder.gopayData = previousClaim.previousData;
      }

      const numericAmount = Number(currentOrder.totalPrice);
      if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        return { kind: 'invalid_amount' as const };
      }
      if (
        currentOrder.paymentId !== observedPaymentId ||
        Math.round(numericAmount * 100) !== Math.round(Number(order.totalPrice) * 100)
      ) {
        return { kind: 'changed' as const };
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
      if (verifiedPayment) {
        const paymentAction = getExistingPaymentAction(verifiedPayment.state);
        if (paymentAction === 'reuse') {
          if (!verifiedPayment.gw_url) {
            return { kind: 'gateway_url_unavailable' as const };
          }

          await tx.order.update({
            where: { id: currentOrder.id },
            data: {
              paymentStatus: 'PENDING',
              status: currentOrder.status === 'CANCELLED' ? 'PENDING' : currentOrder.status,
              gopayData: JSON.parse(JSON.stringify(verifiedPayment)) as Prisma.InputJsonValue,
            },
          });

          return {
            kind: 'reuse' as const,
            paymentId: currentOrder.paymentId!,
            gatewayUrl: verifiedPayment.gw_url,
          };
        }

        if (paymentAction === 'paid') {
          await tx.order.update({
            where: { id: currentOrder.id },
            data: {
              paymentStatus: 'PAID',
              status: currentOrder.status === 'PENDING' ? 'PAID' : currentOrder.status,
              gopayData: JSON.parse(JSON.stringify(verifiedPayment)) as Prisma.InputJsonValue,
            },
          });
          return { kind: 'paid' as const, order: currentOrder, wasAlreadyPaid: false };
        }

        if (paymentAction !== 'retry') {
          return { kind: 'payment_not_terminal' as const };
        }

        previousData = JSON.parse(JSON.stringify(verifiedPayment)) as Prisma.JsonValue;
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
      if (!attempt.wasAlreadyPaid) {
        await sendGopayPaymentSuccessEffects(attempt.order);
      }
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
    if (attempt.kind === 'ambiguous') {
      return NextResponse.json(
        { error: 'Výsledek předchozího pokusu nelze ověřit. Kontaktujte podporu před dalším pokusem.', errorId },
        { status: 409 }
      );
    }
    if (attempt.kind === 'changed') {
      return NextResponse.json(
        { error: 'Stav objednávky se změnil. Obnovte prosím stránku a zkuste to znovu.', errorId },
        { status: 409 }
      );
    }
    if (attempt.kind === 'invalid_amount') {
      logError(errorId, 'Invalid order totalPrice in DB', { orderNumber, totalPrice: order.totalPrice });
      return NextResponse.json({ error: 'Neplatná částka objednávky', errorId }, { status: 400 });
    }
    if (attempt.kind === 'payment_not_terminal') {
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
    if (attempt.kind !== 'create') {
      logError(errorId, 'Unexpected payment attempt result', { kind: attempt.kind });
      return NextResponse.json(
        { error: 'Došlo k neočekávané chybě. Zkuste to prosím znovu.', errorId },
        { status: 500 }
      );
    }

    logInfo('Creating GoPay payment from DB order', {
      orderNumber: attempt.orderNumber,
      amount: attempt.paymentData.amount,
      itemCount: attempt.paymentData.items.length,
    });

    const submissionClaim = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${attempt.orderId} FOR UPDATE`;
      const currentOrder = await tx.order.findUnique({ where: { id: attempt.orderId } });
      if (!currentOrder) return false;

      const currentClaim = readPaymentCreationClaim(currentOrder.gopayData);
      if (
        !currentClaim ||
        currentClaim.claimId !== claimId ||
        currentClaim.phase !== 'reserved' ||
        currentOrder.paymentId !== attempt.previousPaymentId ||
        currentOrder.paymentStatus === 'PAID' ||
        currentOrder.status === 'PAID' ||
        Math.round(Number(currentOrder.totalPrice) * 100) !== attempt.paymentData.amount
      ) {
        return false;
      }

      const submittedData = markPaymentCreationSubmitted(currentOrder.gopayData, claimId);
      if (!submittedData) return false;
      await tx.order.update({
        where: { id: currentOrder.id },
        data: { gopayData: submittedData },
      });
      return true;
    }, { maxWait: 10_000, timeout: 10_000 });

    if (!submissionClaim) {
      return NextResponse.json(
        { error: 'Stav platby se změnil. Obnovte prosím stránku a zkuste to znovu.', errorId },
        { status: 409 }
      );
    }

    providerRequestSubmitted = true;
    let paymentResponse: Response;
    try {
      paymentResponse = await fetch(`${gopayBaseUrl}/payments/payment`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(attempt.paymentData),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      logError(errorId, 'GoPay payment creation outcome is unknown', {
        orderNumber: attempt.orderNumber,
        message: error instanceof Error ? error.message : 'GoPay network error',
      });
      return NextResponse.json(
        { error: 'Výsledek platby nelze bezpečně ověřit. Kontaktujte podporu před dalším pokusem.', errorId },
        { status: 502 }
      );
    }

    if (!paymentResponse.ok) {
      const errorData = await paymentResponse.text().catch(() => '');
      logError(errorId, 'GoPay payment creation failed', {
        status: paymentResponse.status,
        response: errorData,
      });

      if (paymentResponse.status >= 400 && paymentResponse.status < 500) {
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${attempt.orderId} FOR UPDATE`;
          const currentOrder = await tx.order.findUnique({ where: { id: attempt.orderId } });
          if (!currentOrder) return;

          const restoredData = restorePaymentDataFromClaim(currentOrder.gopayData, claimId);
          if (restoredData !== null) {
            await tx.order.update({
              where: { id: currentOrder.id },
              data: { gopayData: restoredData },
            });
          }
        });
      }

      return NextResponse.json(
        {
          error: paymentResponse.status >= 500
            ? 'Výsledek platby nelze bezpečně ověřit. Kontaktujte podporu před dalším pokusem.'
            : 'Nepodařilo se vytvořit platbu v platební bráně. Zkuste to prosím znovu.',
          errorId,
        },
        { status: paymentResponse.status >= 500 ? 502 : 500 }
      );
    }

    let payment: unknown;
    try {
      payment = await paymentResponse.json();
    } catch (error) {
      logError(errorId, 'GoPay returned an unreadable payment response', {
        orderNumber: attempt.orderNumber,
        message: error instanceof Error ? error.message : 'Invalid JSON response',
      });
      return NextResponse.json(
        { error: 'Výsledek platby nelze bezpečně ověřit. Kontaktujte podporu před dalším pokusem.', errorId },
        { status: 502 }
      );
    }

    if (!payment || typeof payment !== 'object' || Array.isArray(payment)) {
      logError(errorId, 'GoPay returned an invalid payment response', { orderNumber: attempt.orderNumber });
      return NextResponse.json(
        { error: 'Výsledek platby nelze bezpečně ověřit. Kontaktujte podporu před dalším pokusem.', errorId },
        { status: 502 }
      );
    }

    const providerPayment = payment as Record<string, unknown>;
    const paymentId =
      typeof providerPayment.id === 'number' || typeof providerPayment.id === 'string'
        ? String(providerPayment.id)
        : '';
    if (!/^\d+$/.test(paymentId)) {
      logError(errorId, 'GoPay returned a payment without a valid id', { orderNumber: attempt.orderNumber });
      return NextResponse.json(
        { error: 'Výsledek platby nelze bezpečně ověřit. Kontaktujte podporu před dalším pokusem.', errorId },
        { status: 502 }
      );
    }

    const gatewayUrl = typeof providerPayment.gw_url === 'string' ? providerPayment.gw_url : '';
    const paymentJson = JSON.parse(JSON.stringify(providerPayment)) as Prisma.InputJsonValue;
    const creation = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${attempt.orderId} FOR UPDATE`;
      const currentOrder = await tx.order.findUnique({ where: { id: attempt.orderId } });
      if (!currentOrder) {
        return { kind: 'missing' as const };
      }

      if (String(currentOrder.paymentId) === paymentId) {
        const boundClaim = readPaymentCreationClaim(currentOrder.gopayData);
        if (boundClaim?.claimId === claimId) {
          await tx.order.update({
            where: { id: currentOrder.id },
            data: {
              gopayData: currentOrder.paymentStatus === 'PAID'
                ? currentOrder.gopayData as Prisma.InputJsonValue
                : paymentJson,
            },
          });
        }
        return {
          kind: 'already_bound' as const,
          paymentStatus: currentOrder.paymentStatus,
          orderStatus: currentOrder.status,
        };
      }

      const currentClaim = readPaymentCreationClaim(currentOrder.gopayData);
      if (!currentClaim || currentClaim.claimId !== claimId) {
        return { kind: 'claim_lost' as const };
      }
      if (currentOrder.paymentStatus === 'PAID' || currentOrder.status === 'PAID') {
        return { kind: 'paid_before_creation' as const };
      }
      if (
        (currentOrder.paymentId !== attempt.previousPaymentId && currentOrder.paymentId !== paymentId) ||
        Math.round(Number(currentOrder.totalPrice) * 100) !== attempt.paymentData.amount
      ) {
        return { kind: 'claim_lost' as const };
      }

      await tx.order.update({
        where: { id: currentOrder.id },
        data: {
          paymentId,
          paymentStatus: 'PENDING',
          status: currentOrder.status === 'CANCELLED' ? 'PENDING' : currentOrder.status,
          gopayData: paymentJson,
        },
      });
      return { kind: 'created' as const };
    }, { maxWait: 10_000, timeout: 10_000 });

    if (creation.kind === 'missing' || creation.kind === 'claim_lost') {
      logError(errorId, 'Created GoPay payment could not be bound to the order', {
        orderNumber: attempt.orderNumber,
        paymentId,
      });
      return NextResponse.json(
        { error: 'Výsledek platby nelze bezpečně ověřit. Kontaktujte podporu před dalším pokusem.', errorId },
        { status: 502 }
      );
    }

    if (
      creation.kind === 'paid_before_creation' ||
      (creation.kind === 'already_bound' &&
        (creation.paymentStatus === 'PAID' || creation.orderStatus === 'PAID'))
    ) {
      return NextResponse.json(
        { error: 'Tato objednávka je již zaplacena', errorId },
        { status: 400 }
      );
    }

    if (
      creation.kind === 'already_bound' &&
      (creation.paymentStatus !== 'PENDING' || creation.orderStatus === 'CANCELLED')
    ) {
      return NextResponse.json(
        { error: 'Stav platby se změnil. Obnovte prosím stránku a zkuste to znovu.', errorId },
        { status: 409 }
      );
    }

    if (!gatewayUrl) {
      return NextResponse.json(
        { error: 'Neplatná odpověď z platební brány. Kontaktujte podporu.', errorId },
        { status: 502 }
      );
    }

    return NextResponse.json({ paymentId, gatewayUrl });
  } catch (error: any) {
    logError(errorId, 'Unexpected error in payment creation', { message: error?.message });
    if (providerRequestSubmitted) {
      return NextResponse.json(
        { error: 'Výsledek platby nelze bezpečně ověřit. Kontaktujte podporu před dalším pokusem.', errorId },
        { status: 502 }
      );
    }
    return NextResponse.json(
      { error: 'Došlo k neočekávané chybě. Zkuste to prosím znovu.', errorId },
      { status: 500 }
    );
  }
}
