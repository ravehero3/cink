import assert from 'node:assert/strict';
import test from 'node:test';
import { Prisma } from '@prisma/client';
import {
  createPaymentCreationClaim,
  getExistingPaymentAction,
  isRecoverableReservedClaim,
  markPaymentCreationSubmitted,
  paymentCreationClaimCoversPayment,
  readPaymentCreationClaim,
  restorePaymentDataFromClaim,
} from '../lib/gopay-payment-attempt';

test('reuses GoPay states that the application considers pending', () => {
  assert.equal(getExistingPaymentAction('CREATED'), 'reuse');
  assert.equal(getExistingPaymentAction('PAYMENT_METHOD_CHOSEN'), 'reuse');
});

test('permits a new attempt only after GoPay confirms a terminal failure', () => {
  assert.equal(getExistingPaymentAction('CANCELED'), 'retry');
  assert.equal(getExistingPaymentAction('TIMEOUTED'), 'retry');
  assert.equal(getExistingPaymentAction('PAID'), 'paid');
  assert.equal(getExistingPaymentAction('AUTHORIZED'), 'blocked');
  assert.equal(getExistingPaymentAction('UNKNOWN'), 'blocked');
});

test('payment creation claims preserve prior provider data and restore it on definite failure', () => {
  const previousData = { id: 123, state: 'CANCELED' } as Prisma.JsonValue;
  const claimData = createPaymentCreationClaim(previousData, 'claim-1', '2026-12-11T00:00:00.000Z');

  assert.deepEqual(readPaymentCreationClaim(claimData as Prisma.JsonValue), {
    claimId: 'claim-1',
    startedAt: '2026-12-11T00:00:00.000Z',
    phase: 'reserved',
    previousData,
  });
  assert.deepEqual(restorePaymentDataFromClaim(claimData as Prisma.JsonValue, 'claim-1'), previousData);
  assert.equal(restorePaymentDataFromClaim(claimData as Prisma.JsonValue, 'claim-2'), null);
  const claim = readPaymentCreationClaim(claimData as Prisma.JsonValue);
  assert.ok(claim);
  assert.equal(paymentCreationClaimCoversPayment(claim, '123'), true);
  assert.equal(paymentCreationClaimCoversPayment(claim, '456'), false);
});

test('payment creation claim restores database null when there was no prior provider data', () => {
  const claimData = createPaymentCreationClaim(null, 'claim-1', '2026-12-11T00:00:00.000Z');

  assert.equal(
    restorePaymentDataFromClaim(claimData as Prisma.JsonValue, 'claim-1'),
    Prisma.DbNull
  );
});

test('only abandoned reserved claims are recoverable; submitted claims remain blocked', () => {
  const claimData = createPaymentCreationClaim(null, 'claim-1', '2026-12-11T00:00:00.000Z');
  const reservedClaim = readPaymentCreationClaim(claimData as Prisma.JsonValue);
  assert.ok(reservedClaim);
  assert.equal(isRecoverableReservedClaim(reservedClaim, Date.parse('2026-12-11T00:02:01.000Z')), true);
  assert.equal(isRecoverableReservedClaim(reservedClaim, Date.parse('2026-12-11T00:01:59.000Z')), false);

  const submittedData = markPaymentCreationSubmitted(claimData as Prisma.JsonValue, 'claim-1');
  assert.ok(submittedData);
  const submittedJson = JSON.parse(JSON.stringify(submittedData)) as Prisma.JsonValue;
  const submittedClaim = readPaymentCreationClaim(submittedJson);
  assert.ok(submittedClaim);
  assert.equal(submittedClaim.phase, 'submitted');
  assert.equal(isRecoverableReservedClaim(submittedClaim, Date.parse('2026-12-12T00:00:00.000Z')), false);
  assert.equal(paymentCreationClaimCoversPayment(submittedClaim, 'new-payment'), true);
  assert.equal(markPaymentCreationSubmitted(submittedJson, 'different-claim'), null);
});
