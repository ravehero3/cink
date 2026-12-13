import { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import { prisma, withRetry } from '@/lib/prisma';
import {
  paymentCreationClaimCoversPayment,
  paymentCreationClaimMatchesPreviousPayment,
  readPaymentCreationClaim,
} from '@/lib/gopay-payment-attempt';
import { sendGopayPaymentSuccessEffects } from '@/lib/gopay-payment-success';
import { ensurePacketaPacketForOrder } from '@/lib/packeta-order';
import type { GopayPaymentStatus } from '@/lib/gopay';

export function validateGopayPaymentMatch(
  order: {
    orderNumber: string;
    totalPrice: unknown;
    paymentId: string | null;
    gopayData: Prisma.JsonValue | null | undefined;
  },
  paymentData: GopayPaymentStatus
): { ok: true } | { ok: false; kind: 'missing_fields' | 'payment_mismatch' | 'amount_mismatch' } {
  if (!paymentData.order_number || !paymentData.state) {
    return { ok: false, kind: 'missing_fields' };
  }

  if (paymentData.order_number !== order.orderNumber) {
    return { ok: false, kind: 'payment_mismatch' };
  }

  const claim = readPaymentCreationClaim(order.gopayData ?? null);
  if (
    order.paymentId &&
    String(order.paymentId) !== String(paymentData.id) &&
    !paymentCreationClaimCoversPayment(claim, String(paymentData.id))
  ) {
    return { ok: false, kind: 'payment_mismatch' };
  }

  const expectedAmountHaleru = Math.round(Number(order.totalPrice) * 100);
  const gopayAmount = Number(paymentData.amount);
  if (
    paymentData.currency !== 'CZK' ||
    !Number.isFinite(gopayAmount) ||
    Math.abs(gopayAmount - expectedAmountHaleru) > 100
  ) {
    return { ok: false, kind: 'amount_mismatch' };
  }

  return { ok: true };
}

export function computeReconciledOrderStatuses(
  current: { status: OrderStatus; paymentStatus: PaymentStatus },
  gopayState: string
): {
  paymentStatus: PaymentStatus;
  status: OrderStatus;
  shouldRunSideEffects: boolean;
} {
  const wasAlreadyPaid = current.paymentStatus === 'PAID';
  let newPaymentStatus: PaymentStatus = current.paymentStatus;
  let newOrderStatus: OrderStatus = current.status;

  switch (gopayState) {
    case 'PAID':
      newPaymentStatus = 'PAID';
      if (current.status === 'PENDING') {
        newOrderStatus = 'PAID';
      }
      break;
    case 'CANCELED':
    case 'TIMEOUTED':
      if (!wasAlreadyPaid) {
        newPaymentStatus = 'FAILED';
        if (current.status === 'PENDING') {
          newOrderStatus = 'CANCELLED';
        }
      }
      break;
    case 'REFUNDED':
      newPaymentStatus = 'REFUNDED';
      break;
    case 'CREATED':
    case 'PAYMENT_METHOD_CHOSEN':
    case 'AUTHORIZED':
      if (!wasAlreadyPaid) {
        newPaymentStatus = 'PENDING';
      }
      break;
  }

  // Only fire post-payment emails/journeys for newly paid active orders, not
  // historical orders already shipped/completed manually.
  const isActiveUnfulfilledOrder = current.status === 'PENDING' || current.status === 'PAID';
  const shouldRunSideEffects =
    gopayState === 'PAID' && !wasAlreadyPaid && isActiveUnfulfilledOrder;

  return {
    paymentStatus: newPaymentStatus,
    status: newOrderStatus,
    shouldRunSideEffects,
  };
}

export type ReconcileResult =
  | { kind: 'missing' }
  | { kind: 'missing_fields' | 'payment_mismatch' | 'amount_mismatch' }
  | {
      kind: 'updated';
      gopayState: string;
      paymentStatus: string;
      orderStatus: string;
      changed: boolean;
    };

/**
 * Lock an order row in PostgreSQL, verify authoritative GoPay payment details
 * against the stored order, update statuses cleanly, and optionally run
 * post-payment notifications.
 */
export async function reconcileOrderWithGopayPayment(
  orderId: string,
  paymentData: GopayPaymentStatus,
  options: { triggerSideEffects?: boolean } = {}
): Promise<ReconcileResult> {
  const triggerSideEffects = options.triggerSideEffects !== false;

  const txResult = await withRetry(() =>
    prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
      const currentOrder = await tx.order.findUnique({ where: { id: orderId } });
      if (!currentOrder) {
        return { kind: 'missing' as const };
      }

      const match = validateGopayPaymentMatch(currentOrder, paymentData);
      if (!match.ok) {
        return { kind: match.kind };
      }

      const next = computeReconciledOrderStatuses(currentOrder, paymentData.state);
      const changed =
        next.paymentStatus !== currentOrder.paymentStatus ||
        next.status !== currentOrder.status ||
        String(currentOrder.paymentId || '') !== String(paymentData.id);

      const currentClaim = readPaymentCreationClaim(currentOrder.gopayData);
      const keepClaimGopayData =
        currentClaim &&
        paymentCreationClaimMatchesPreviousPayment(currentClaim, String(paymentData.id));

      const updatedOrder = await tx.order.update({
        where: { id: currentOrder.id },
        data: {
          paymentStatus: next.paymentStatus,
          status: next.status,
          paymentId: String(paymentData.id),
          gopayData: keepClaimGopayData
            ? (currentOrder.gopayData as any)
            : (paymentData as any),
          updatedAt: new Date(),
        },
      });

      return {
        kind: 'updated' as const,
        order: updatedOrder,
        shouldRunSideEffects: next.shouldRunSideEffects,
        changed,
      };
    })
  );

  if (txResult.kind !== 'updated') {
    return txResult;
  }

  if (triggerSideEffects && txResult.shouldRunSideEffects) {
    await sendGopayPaymentSuccessEffects(txResult.order);
    await ensurePacketaPacketForOrder(txResult.order.id).catch((err) => {
      console.error('Failed to auto-create Packeta packet on PAID order:', err);
    });
  }

  return {
    kind: 'updated',
    gopayState: paymentData.state,
    paymentStatus: txResult.order.paymentStatus,
    orderStatus: txResult.order.status,
    changed: txResult.changed,
  };
}
