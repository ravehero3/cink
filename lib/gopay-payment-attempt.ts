import { Prisma } from '@prisma/client';

const PAYMENT_CREATION_CLAIM_KEY = '__gopayPaymentCreation';

export type ExistingPaymentAction = 'reuse' | 'retry' | 'paid' | 'blocked';

export interface PaymentCreationClaim {
  claimId: string;
  startedAt: string;
  previousData: Prisma.JsonValue;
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

  return {
    claimId: claim.claimId,
    startedAt: claim.startedAt,
    previousData: claim.previousData,
  };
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
      previousData: serializedPreviousData,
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
