import crypto from 'node:crypto';

export function normalizeTableNumber(raw, tableCount = 20) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const trimmed = String(raw).trim();
  if (!/^\d{1,3}$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < 1 || num > tableCount) return null;
  return String(num).padStart(2, '0');
}

export function generateOrderCode(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const yy = parts.find((p) => p.type === 'year')?.value || '00';
  const mm = parts.find((p) => p.type === 'month')?.value || '01';
  const dd = parts.find((p) => p.type === 'day')?.value || '01';
  const rand = crypto.randomBytes(4).toString('hex');
  return `CAFE-${yy}${mm}${dd}-${rand}`;
}

export function buildOrderSnapshot(requestedItems, fetchedMenus) {
  const menuMap = new Map(fetchedMenus.map((m) => [Number(m.id), m]));
  const unavailableNames = [];
  const snapshotItems = [];
  let totalAmount = 0;

  for (const item of requestedItems) {
    const menu = menuMap.get(Number(item.menu_id));
    if (!menu || menu.is_deleted) {
      unavailableNames.push(`ID #${item.menu_id}`);
      continue;
    }
    if (!menu.is_available) {
      unavailableNames.push(menu.name);
      continue;
    }
    const price = Number(menu.price);
    const quantity = Number(item.quantity);
    totalAmount += price * quantity;
    snapshotItems.push({
      menu_id: Number(menu.id),
      menu_name_snapshot: menu.name,
      price_at_order: price,
      quantity,
      custom_note: item.custom_note?.trim() ? item.custom_note.trim() : null,
    });
  }

  if (unavailableNames.length > 0) {
    const err = new Error(`Menu sedang tidak tersedia: ${[...new Set(unavailableNames)].join(', ')}.`);
    err.status = 409;
    err.code = 'ITEM_UNAVAILABLE';
    throw err;
  }

  return { snapshotItems, totalAmount };
}

export function validateStatusTransition({ currentOrderStatus, nextOrderStatus, paymentStatus }) {
  if (currentOrderStatus === 'CANCELLED' || currentOrderStatus === 'COMPLETED') {
    return {
      ok: false,
      message: `Pesanan berstatus ${currentOrderStatus} tidak dapat diubah lagi.`,
    };
  }

  if (nextOrderStatus === 'PREPARING') {
    if (currentOrderStatus !== 'PENDING') {
      return { ok: false, message: 'Hanya pesanan PENDING yang bisa mulai diproses dapur.' };
    }
    if (paymentStatus !== 'PAID') {
      return { ok: false, message: 'Pesanan harus berstatus PAID sebelum diproses dapur.' };
    }
    return { ok: true };
  }

  if (nextOrderStatus === 'COMPLETED') {
    if (currentOrderStatus !== 'PREPARING') {
      return { ok: false, message: 'Pesanan harus melalui status PREPARING sebelum COMPLETED.' };
    }
    return { ok: true };
  }

  if (nextOrderStatus === 'CANCELLED') {
    if (currentOrderStatus !== 'PENDING') {
      return { ok: false, message: 'Pesanan hanya bisa dibatalkan saat masih PENDING.' };
    }
    return { ok: true };
  }

  return { ok: false, message: 'Transisi status pesanan tidak valid.' };
}

export function mapMidtransStatus({ transactionStatus, fraudStatus, currentOrderStatus }) {
  if (transactionStatus === 'settlement') {
    return { paymentStatus: 'PAID', orderStatus: currentOrderStatus };
  }
  if (transactionStatus === 'capture') {
    if (fraudStatus === 'deny') {
      return {
        paymentStatus: 'FAILED',
        orderStatus: currentOrderStatus === 'PENDING' ? 'CANCELLED' : currentOrderStatus,
      };
    }
    if (fraudStatus === 'challenge') {
      return { paymentStatus: 'UNPAID', orderStatus: currentOrderStatus };
    }
    return { paymentStatus: 'PAID', orderStatus: currentOrderStatus };
  }
  if (transactionStatus === 'expire' || transactionStatus === 'cancel' || transactionStatus === 'deny') {
    return {
      paymentStatus: 'FAILED',
      orderStatus: currentOrderStatus === 'PENDING' ? 'CANCELLED' : currentOrderStatus,
    };
  }
  return { paymentStatus: 'UNPAID', orderStatus: currentOrderStatus };
}

export function canConfirmCash(order) {
  if (order.payment_method !== 'CASH') {
    return { ok: false, message: 'Konfirmasi tunai hanya untuk pesanan dengan metode CASH.' };
  }
  if (order.order_status === 'CANCELLED') {
    return { ok: false, message: 'Pesanan yang sudah dibatalkan tidak bisa dihidupkan kembali.' };
  }
  if (order.payment_status !== 'UNPAID') {
    return { ok: false, message: 'Pesanan ini sudah diproses pembayarannya.' };
  }
  return { ok: true };
}

export function canEditOrderItems(order) {
  if (order.order_status !== 'PENDING') {
    return { ok: false, message: 'Pesanan hanya bisa diubah saat status dapur masih PENDING.' };
  }
  if (order.payment_method === 'ONLINE' && order.payment_status === 'UNPAID') {
    return {
      ok: false,
      message: 'Pesanan online yang belum dibayar tidak bisa diubah karena nominal terikat Midtrans.',
    };
  }
  return { ok: true };
}

export function verifyMidtransSignature({ orderId, statusCode, grossAmount, serverKey, signatureKey }) {
  if (!orderId || !statusCode || !grossAmount || !serverKey || typeof signatureKey !== 'string') {
    return false;
  }
  const expected = crypto
    .createHash('sha512')
    .update(`${orderId}${statusCode}${grossAmount}${serverKey}`)
    .digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signatureKey.toLowerCase(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function summarizeDailyOrders(rows) {
  let paidCount = 0;
  let cashCount = 0;
  let cashTotal = 0;
  let onlineCount = 0;
  let onlineTotal = 0;
  let unpaidCount = 0;
  let cancelledCount = 0;

  for (const row of rows) {
    if (row.order_status === 'CANCELLED') {
      cancelledCount += 1;
      continue;
    }
    if (row.payment_status !== 'PAID') {
      unpaidCount += 1;
      continue;
    }
    const amount = Number(row.total_amount || 0);
    paidCount += 1;
    if (row.payment_method === 'CASH') {
      cashCount += 1;
      cashTotal += amount;
    } else {
      onlineCount += 1;
      onlineTotal += amount;
    }
  }

  return {
    paid_count: paidCount,
    cash_count: cashCount,
    cash_total: cashTotal,
    online_count: onlineCount,
    online_total: onlineTotal,
    grand_total: cashTotal + onlineTotal,
    unpaid_count: unpaidCount,
    cancelled_count: cancelledCount,
  };
}
