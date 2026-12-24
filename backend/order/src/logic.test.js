import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  buildOrderSnapshot,
  canConfirmCash,
  canEditOrderItems,
  generateOrderCode,
  mapMidtransStatus,
  normalizeTableNumber,
  summarizeDailyOrders,
  validateStatusTransition,
  verifyMidtransSignature,
} from './logic.js';

test('normalizeTableNumber validates range and pads 2 digits', () => {
  assert.equal(normalizeTableNumber('5', 20), '05');
  assert.equal(normalizeTableNumber('20', 20), '20');
  assert.equal(normalizeTableNumber('0', 20), null);
  assert.equal(normalizeTableNumber('21', 20), null);
  assert.equal(normalizeTableNumber('A1', 20), null);
});

test('generateOrderCode uses random suffix and CAFE prefix', () => {
  const a = generateOrderCode(new Date('2026-12-20T07:00:00Z'));
  const b = generateOrderCode(new Date('2026-12-20T07:00:00Z'));
  assert.match(a, /^CAFE-261220-[0-9a-f]{8}$/);
  assert.notEqual(a, b);
});

test('buildOrderSnapshot recalculates total from backend prices and trims notes', () => {
  const menus = [
    { id: 1, name: 'Es Kopi Susu', price: 22000, is_available: true, is_deleted: false },
    { id: 2, name: 'Croissant', price: 19000, is_available: true, is_deleted: false },
  ];
  const { snapshotItems, totalAmount } = buildOrderSnapshot(
    [
      { menu_id: 1, quantity: 2, custom_note: '  less sugar ' },
      { menu_id: 2, quantity: 1, custom_note: '   ' },
    ],
    menus
  );
  assert.equal(totalAmount, 63000);
  assert.equal(snapshotItems[0].custom_note, 'less sugar');
  assert.equal(snapshotItems[1].custom_note, null);
});

test('buildOrderSnapshot rejects unavailable or soft-deleted items with 409', () => {
  const menus = [
    { id: 1, name: 'Hot Latte', price: 24000, is_available: false, is_deleted: false },
  ];
  assert.throws(
    () => buildOrderSnapshot([{ menu_id: 1, quantity: 1 }], menus),
    (err) => err.status === 409 && err.code === 'ITEM_UNAVAILABLE'
  );
});

test('validateStatusTransition enforces PAID before PREPARING and CANCELLED rules', () => {
  assert.equal(
    validateStatusTransition({
      currentOrderStatus: 'PENDING',
      nextOrderStatus: 'PREPARING',
      paymentStatus: 'UNPAID',
    }).ok,
    false
  );
  assert.equal(
    validateStatusTransition({
      currentOrderStatus: 'PENDING',
      nextOrderStatus: 'PREPARING',
      paymentStatus: 'PAID',
    }).ok,
    true
  );
  assert.equal(
    validateStatusTransition({
      currentOrderStatus: 'PREPARING',
      nextOrderStatus: 'COMPLETED',
      paymentStatus: 'PAID',
    }).ok,
    true
  );
  assert.equal(
    validateStatusTransition({
      currentOrderStatus: 'PREPARING',
      nextOrderStatus: 'CANCELLED',
      paymentStatus: 'PAID',
    }).ok,
    false
  );
});

test('mapMidtransStatus maps settlement to PAID and expire to FAILED + CANCELLED', () => {
  assert.deepEqual(
    mapMidtransStatus({ transactionStatus: 'settlement', currentOrderStatus: 'PENDING' }),
    { paymentStatus: 'PAID', orderStatus: 'PENDING' }
  );
  assert.deepEqual(
    mapMidtransStatus({ transactionStatus: 'expire', currentOrderStatus: 'PENDING' }),
    { paymentStatus: 'FAILED', orderStatus: 'CANCELLED' }
  );
});

test('cash confirmation and item edit rules handle PAID PENDING and block ONLINE UNPAID or PREPARING', () => {
  assert.equal(
    canConfirmCash({ payment_method: 'CASH', payment_status: 'UNPAID', order_status: 'CANCELLED' }).ok,
    false
  );
  assert.equal(
    canConfirmCash({ payment_method: 'CASH', payment_status: 'UNPAID', order_status: 'PENDING' }).ok,
    true
  );
  assert.equal(
    canEditOrderItems({ payment_method: 'ONLINE', payment_status: 'PAID', order_status: 'PENDING' }).ok,
    true
  );
  assert.equal(
    canEditOrderItems({ payment_method: 'CASH', payment_status: 'PAID', order_status: 'PENDING' }).ok,
    true
  );
  assert.equal(
    canEditOrderItems({ payment_method: 'CASH', payment_status: 'UNPAID', order_status: 'PENDING' }).ok,
    true
  );
  assert.equal(
    canEditOrderItems({ payment_method: 'ONLINE', payment_status: 'UNPAID', order_status: 'PENDING' }).ok,
    false
  );
  assert.equal(
    canEditOrderItems({ payment_method: 'ONLINE', payment_status: 'PAID', order_status: 'PREPARING' }).ok,
    false
  );
});

test('verifyMidtransSignature checks SHA-512 signature safely', () => {
  const orderId = 'CAFE-261220-a1b2c3d4';
  const statusCode = '200';
  const grossAmount = '44000.00';
  const serverKey = 'SB-Mid-server-test';
  const sig = crypto
    .createHash('sha512')
    .update(`${orderId}${statusCode}${grossAmount}${serverKey}`)
    .digest('hex');

  assert.equal(
    verifyMidtransSignature({ orderId, statusCode, grossAmount, serverKey, signatureKey: sig }),
    true
  );
  assert.equal(
    verifyMidtransSignature({ orderId, statusCode, grossAmount, serverKey, signatureKey: 'deadbeef' }),
    false
  );
});

test('summarizeDailyOrders separates PAID cash and online totals and excludes unpaid/cancelled', () => {
  const result = summarizeDailyOrders([
    { payment_method: 'CASH', payment_status: 'PAID', order_status: 'COMPLETED', total_amount: 44000 },
    { payment_method: 'ONLINE', payment_status: 'PAID', order_status: 'PREPARING', total_amount: 60000 },
    { payment_method: 'CASH', payment_status: 'UNPAID', order_status: 'PENDING', total_amount: 20000 },
    { payment_method: 'ONLINE', payment_status: 'FAILED', order_status: 'CANCELLED', total_amount: 18000 },
  ]);
  assert.deepEqual(result, {
    paid_count: 2,
    cash_count: 1,
    cash_total: 44000,
    online_count: 1,
    online_total: 60000,
    grand_total: 104000,
    unpaid_count: 1,
    cancelled_count: 1,
  });
});
