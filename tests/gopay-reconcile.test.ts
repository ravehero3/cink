import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeReconciledOrderStatuses,
  validateGopayPaymentMatch,
} from '../lib/gopay-payment-reconcile';

test('computeReconciledOrderStatuses marks PENDING orders PAID and runs side effects', () => {
  const res = computeReconciledOrderStatuses(
    { status: 'PENDING', paymentStatus: 'PENDING' },
    'PAID'
  );
  assert.deepEqual(res, {
    paymentStatus: 'PAID',
    status: 'PAID',
    shouldRunSideEffects: true,
  });
});

test('computeReconciledOrderStatuses marks SHIPPED orders paymentStatus=PAID without re-running side effects', () => {
  const res = computeReconciledOrderStatuses(
    { status: 'SHIPPED', paymentStatus: 'PENDING' },
    'PAID'
  );
  assert.deepEqual(res, {
    paymentStatus: 'PAID',
    status: 'SHIPPED',
    shouldRunSideEffects: false,
  });
});

test('computeReconciledOrderStatuses does not re-run side effects or downgrade already PAID orders', () => {
  assert.deepEqual(
    computeReconciledOrderStatuses({ status: 'PAID', paymentStatus: 'PAID' }, 'PAID'),
    { paymentStatus: 'PAID', status: 'PAID', shouldRunSideEffects: false }
  );
  assert.deepEqual(
    computeReconciledOrderStatuses({ status: 'PAID', paymentStatus: 'PAID' }, 'CANCELED'),
    { paymentStatus: 'PAID', status: 'PAID', shouldRunSideEffects: false }
  );
});

test('validateGopayPaymentMatch enforces orderNumber, paymentId, amount, and currency', () => {
  const order = {
    orderNumber: 'UFO26049',
    totalPrice: 897,
    paymentId: '9331141096',
    gopayData: null,
  };

  assert.deepEqual(
    validateGopayPaymentMatch(order, {
      id: 9331141096,
      state: 'PAID',
      order_number: 'UFO26049',
      amount: 89700,
      currency: 'CZK',
    }),
    { ok: true }
  );

  assert.deepEqual(
    validateGopayPaymentMatch(order, {
      id: 999,
      state: 'PAID',
      order_number: 'UFO26049',
      amount: 89700,
      currency: 'CZK',
    }),
    { ok: false, kind: 'payment_mismatch' }
  );

  assert.deepEqual(
    validateGopayPaymentMatch(order, {
      id: 9331141096,
      state: 'PAID',
      order_number: 'UFO26049',
      amount: 100,
      currency: 'CZK',
    }),
    { ok: false, kind: 'amount_mismatch' }
  );
});
