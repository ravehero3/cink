import { Prisma } from '@prisma/client';

const PAYMENT_CREATION_CLAIM_KEY = '__gopayPaymentCreation';
export const RESERVED_CLAIM_RECOVERY_MS = 2 * 60 * 1000;

export type ExistingPaymentAction = 'reuse' | 'retry' | 'paid' | 'blocked';
export type PaymentCreationClaimPhase = 'reserved' | 'submitted';

export interface PaymentCreationClaim {
  claimId: string;
  startedAt: string;
  phase: PaymentCreationClaimPhase;
  previousData: Prisma.JsonValue;
}

export function paymentCreationClaimMatchesPreviousPayment(
  claim: PaymentCreationClaim | null,
  paymentId: string
): boolean {
  if (!claim) return false;
  const previousData = claim.previousData;
  if (previousData === null || typeof previousData !== 'object' || Array.isArray(previousData)) {
    return false;
  }

  const previousPaymentId = (previousData as Prisma.JsonObject).id;
  return (
    (typeof previousPaymentId === 'number' || typeof previousPaymentId === 'string') &&
    String(previousPaymentId) === paymentId
  );
}

export function paymentCreationClaimCoversPayment(
  claim: PaymentCreationClaim | null,
  paymentId: string
): boolean {
  if (!claim) return false;
  if (claim.phase === 'submitted') return true;
  return paymentCreationClaimMatchesPreviousPayment(claim, paymentId);
}

export function getExistingPaymentAction(state: string): ExistingPaymentAction {
  switch (state) {
    case 'CREATED':
    case 'PAYMENT_METHOD_CHOSEN':
      return 'reuse';
    case 'CANCELED':
    case 'TIMEOUTED':
      return 'retry';
    case 'PAID':
      return 'paid';
    default:
      return 'blocked';
  }
}

export function readPaymentCreationClaim(data: Prisma.JsonValue): PaymentCreationClaim | null {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    return null;
  }

  const claim = (data as Prisma.JsonObject)[PAYMENT_CREATION_CLAIM_KEY];
  if (
    claim === null ||
    typeof claim !== 'object' ||
    Array.isArray(claim) ||
    typeof claim.claimId !== 'string' ||
    typeof claim.startedAt !== 'string' ||
    !Object.prototype.hasOwnProperty.call(claim, 'previousData')
  ) {
    return null;
  }

  const previousData = claim.previousData;
  if (previousData === undefined) {
    return null;
  }

  const phase =
    claim.phase === 'reserved'
      ? 'reserved'
      : 'submitted';

  return {
    claimId: claim.claimId,
    startedAt: claim.startedAt,
    phase,
    previousData,
  };
}

export function isRecoverableReservedClaim(
  claim: PaymentCreationClaim,
  now: number = Date.now()
): boolean {
  const startedAt = Date.parse(claim.startedAt);
  return (
    claim.phase === 'reserved' &&
    Number.isFinite(startedAt) &&
    now - startedAt >= RESERVED_CLAIM_RECOVERY_MS
  );
}

export function createPaymentCreationClaim(
  previousData: Prisma.JsonValue,
  claimId: string,
  startedAt: string
): Prisma.InputJsonValue {
  const serializedPreviousData =
    previousData === null
      ? null
      : (JSON.parse(JSON.stringify(previousData)) as Prisma.InputJsonValue);

  return {
    [PAYMENT_CREATION_CLAIM_KEY]: {
      claimId,
      startedAt,
      phase: 'reserved',
      previousData: serializedPreviousData,
    },
  };
}

export function markPaymentCreationSubmitted(
  data: Prisma.JsonValue,
  claimId: string
): Prisma.InputJsonValue | null {
  const claim = readPaymentCreationClaim(data);
  if (!claim || claim.claimId !== claimId || claim.phase !== 'reserved') {
    return null;
  }

  return {
    [PAYMENT_CREATION_CLAIM_KEY]: {
      claimId: claim.claimId,
      startedAt: claim.startedAt,
      phase: 'submitted',
      previousData:
        claim.previousData === null
          ? null
          : (JSON.parse(JSON.stringify(claim.previousData)) as Prisma.InputJsonValue),
    },
  };
}

export function restorePaymentDataFromClaim(
  data: Prisma.JsonValue,
  claimId: string
): Prisma.InputJsonValue | typeof Prisma.DbNull | null {
  const claim = readPaymentCreationClaim(data);
  if (!claim || claim.claimId !== claimId) {
    return null;
  }

  if (claim.previousData === null) {
    return Prisma.DbNull;
  }

  return JSON.parse(JSON.stringify(claim.previousData)) as Prisma.InputJsonValue;
}
