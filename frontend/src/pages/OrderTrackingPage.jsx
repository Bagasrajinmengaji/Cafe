import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BackIcon } from '../components/Icons.jsx';
import { apiFetch, ensureMidtransSnapLoaded, formatRupiah, formatTime } from '../lib/api.js';

function paymentBadge(order) {
  if (order.payment_status === 'PAID') {
    return { label: 'Lunas', className: 'bg-[#DCFCE7] text-[#14532D]' };
  }
  if (order.payment_status === 'FAILED' || order.order_status === 'CANCELLED') {
    return { label: 'Gagal / Batal', className: 'bg-[#FEE2E2] text-[#991B1B]' };
  }
  return {
    label: order.payment_method === 'CASH' ? 'Menunggu Bayar di Kasir' : 'Menunggu Pembayaran Online',
    className: 'bg-[#FEF3C7] text-[#78350F]',
  };
}

function kitchenStepInfo(order) {
  if (order.order_status === 'CANCELLED') {
    return {
      title: 'Pesanan Dibatalkan',
      desc: 'Pesanan ini telah dibatalkan atau melewati batas waktu pembayaran.',
    };
  }
  if (order.order_status === 'COMPLETED') {
    return {
      title: 'Pesanan Selesai',
      desc: 'Pesanan Anda sudah siap disajikan. Selamat menikmati di Cafenan 23.',
    };
  }
  if (order.order_status === 'PREPARING') {
    return {
      title: 'Sedang Disiapkan Dapur',
      desc: 'Pembayaran telah diterima dan barista/dapur sedang menyiapkan pesanan Anda.',
    };
  }
  if (order.payment_status === 'PAID') {
    return {
      title: 'Pembayaran Diterima, Menunggu Antrean Dapur',
      desc: 'Pesanan Anda sudah lunas dan segera masuk proses pembuatan.',
    };
  }
  return {
    title: 'Menunggu Pembayaran',
    desc:
      order.payment_method === 'CASH'
        ? `Silakan menuju kasir dan sebutkan Meja ${order.table_number}.`
        : 'Selesaikan pembayaran online agar pesanan segera diteruskan ke dapur.',
  };
}

export default function OrderTrackingPage() {
  const { orderCode } = useParams();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');

  const fetchOrder = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const data = await apiFetch(`/api/orders/${encodeURIComponent(orderCode)}`);
        setOrder(data.order);
        setError('');
      } catch (err) {
        if (!silent) setError(err.message || 'Gagal memuat status pesanan.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [orderCode]
  );

  useEffect(() => {
    fetchOrder(false);
  }, [fetchOrder]);

  useEffect(() => {
    if (!order) return undefined;
    if (order.order_status === 'COMPLETED' || order.order_status === 'CANCELLED') {
      return undefined;
    }
    const timer = setInterval(() => {
      fetchOrder(true);
    }, 10_000);
    return () => clearInterval(timer);
  }, [order, fetchOrder]);

  async function handleSyncPayment() {
    if (!order || syncing) return;
    setSyncing(true);
    setSyncMessage('');
    try {
      const data = await apiFetch(`/api/orders/${encodeURIComponent(order.order_code)}/sync-payment`, {
        method: 'POST',
      });
      setOrder(data.order);
      if (data.order.payment_status === 'PAID') {
        setSyncMessage('Pembayaran terkonfirmasi lunas.');
      } else if (data.order.payment_status === 'FAILED') {
        setSyncMessage('Pembayaran gagal atau kedaluwarsa.');
      } else {
        setSyncMessage('Pembayaran belum tercatat lunas di Midtrans. Coba lagi setelah membayar.');
      }
    } catch (err) {
      setSyncMessage(err.message || 'Gagal memeriksa status pembayaran.');
    } finally {
      setSyncing(false);
    }
  }

  async function handlePayNow() {
    if (!order?.snap_token) return;
    setSyncMessage('');
    const snap = await ensureMidtransSnapLoaded();
    if (!snap) {
      setSyncMessage('Popup Midtrans gagal dimuat. Periksa koneksi internet Anda lalu muat ulang halaman.');
      return;
    }
    snap.pay(order.snap_token, {
      onSuccess: () => handleSyncPayment(),
      onPending: () => handleSyncPayment(),
      onError: () => setSyncMessage('Pembayaran belum berhasil diselesaikan.'),
      onClose: () => {},
    });
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FDEFD3] text-[#6F2F14] flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl border border-[#EAD6B8] p-6 max-w-md w-full text-center">
          <p className="font-bold text-lg">Memuat detail pesanan {orderCode}...</p>
          <p className="text-sm text-[#7A4B35] mt-1">Mohon tunggu sebentar.</p>
        </div>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="min-h-screen bg-[#FDEFD3] text-[#6F2F14] flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl border border-[#EAD6B8] p-6 max-w-md w-full text-center space-y-4">
          <h1 className="text-2xl font-extrabold text-[#991B1B]">Pesanan Tidak Dapat Dimuat</h1>
          <p className="text-sm text-[#7A4B35]">{error || 'Data pesanan tidak ditemukan.'}</p>
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => fetchOrder(false)}
              className="w-full min-h-[48px] rounded-full bg-[#FFC93C] text-[#6F2F14] font-bold text-sm cursor-pointer"
            >
              Coba Muat Ulang
            </button>
            <Link
              to="/"
              className="w-full min-h-[48px] rounded-full border border-[#D8BFA0] inline-flex items-center justify-center font-semibold text-sm"
            >
              Kembali ke Menu Utama
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const badge = paymentBadge(order);
  const step = kitchenStepInfo(order);
  const stepOrder = ['PENDING', 'PREPARING', 'COMPLETED'];
  const currentIdx = stepOrder.indexOf(order.order_status);

  return (
    <div className="min-h-screen bg-[#FDEFD3] text-[#6F2F14] pb-12">
      <header className="max-w-lg mx-auto px-4 pt-5 pb-3 flex items-center justify-between gap-3">
        <Link
          to={`/?table=${order.table_number}`}
          className="min-h-[44px] px-3.5 rounded-xl bg-white border border-[#EAD6B8] inline-flex items-center gap-1.5 text-sm font-semibold"
        >
          <BackIcon className="w-4 h-4" />
          <span>Menu</span>
        </Link>
        <span className="text-sm font-bold">Cafenan 23</span>
      </header>

      <main className="max-w-lg mx-auto px-4 space-y-4">
        {/* Cash Unpaid Prominent Table Callout */}
        {order.payment_method === 'CASH' &&
          order.payment_status === 'UNPAID' &&
          order.order_status !== 'CANCELLED' && (
            <section className="bg-white rounded-3xl border-2 border-[#6F2F14] p-6 text-center space-y-2">
              <p className="text-sm font-semibold text-[#7A4B35]">Pembayaran Tunai di Kasir</p>
              <p className="text-4xl font-extrabold">Meja {order.table_number}</p>
              <p className="text-base font-bold">
                Sebutkan nomor meja {order.table_number} di kasir
              </p>
              <p className="text-sm text-[#7A4B35]">
                Total yang perlu dibayar:{' '}
                <strong className="text-[#6F2F14]">{formatRupiah(order.total_amount)}</strong>
              </p>
            </section>
          )}

        {/* Order Status Summary Card */}
        <section className="bg-white rounded-3xl border border-[#EAD6B8] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-[#7A4B35]">Kode Pesanan</p>
              <h1 className="text-xl font-extrabold">{order.order_code}</h1>
              <p className="text-xs text-[#7A4B35] mt-0.5">
                Meja {order.table_number} • Dibuat {formatTime(order.created_at)}
              </p>
            </div>
            <span className={`px-3 py-1 rounded-md text-xs font-bold ${badge.className}`}>
              {badge.label}
            </span>
          </div>

          <div className="rounded-2xl bg-[#FDEFD3] border border-[#EAD6B8] p-4">
            <h2 className="text-lg font-extrabold">{step.title}</h2>
            <p className="text-sm text-[#7A4B35] mt-1">{step.desc}</p>
          </div>

          {order.order_status !== 'CANCELLED' && (
            <ol className="grid grid-cols-3 gap-2 text-center text-xs font-semibold">
              {[
                { key: 'PENDING', label: '1. Diterima' },
                { key: 'PREPARING', label: '2. Dimasak' },
                { key: 'COMPLETED', label: '3. Selesai' },
              ].map((s, idx) => {
                const active = currentIdx >= idx;
                return (
                  <li
                    key={s.key}
                    className={`py-2.5 px-2 rounded-xl border ${
                      active
                        ? 'bg-[#6F2F14] text-[#FDEFD3] border-[#6F2F14]'
                        : 'bg-white text-[#7A4B35] border-[#EAD6B8]'
                    }`}
                  >
                    {s.label}
                  </li>
                );
              })}
            </ol>
          )}

          {/* Online Payment Actions */}
          {order.payment_method === 'ONLINE' &&
            order.payment_status === 'UNPAID' &&
            order.order_status !== 'CANCELLED' && (
              <div className="space-y-2.5 pt-1">
                {order.snap_token && (
                  <button
                    type="button"
                    onClick={handlePayNow}
                    className="w-full min-h-[50px] rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] text-[#6F2F14] font-bold text-base cursor-pointer"
                  >
                    Bayar Sekarang ({formatRupiah(order.total_amount)})
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSyncPayment}
                  disabled={syncing}
                  className="w-full min-h-[48px] rounded-full bg-white border-2 border-[#6F2F14] text-[#6F2F14] font-bold text-sm cursor-pointer"
                >
                  {syncing ? 'Memeriksa Status...' : 'Cek Status Bayar'}
                </button>
              </div>
            )}

          {syncMessage && (
            <p
              role="status"
              className="rounded-xl bg-[#FDEFD3] border border-[#EAD6B8] p-3 text-sm font-medium text-[#6F2F14]"
            >
              {syncMessage}
            </p>
          )}

          {order.order_status !== 'COMPLETED' && order.order_status !== 'CANCELLED' && (
            <p className="text-xs text-[#7A4B35] text-center">
              Halaman ini memperbarui status otomatis setiap 10 detik.
            </p>
          )}
        </section>

        {/* Receipt Items */}
        <section className="bg-white rounded-3xl border border-[#EAD6B8] p-5 space-y-3">
          <h2 className="text-lg font-extrabold">Rincian Pesanan</h2>
          <ul className="divide-y divide-[#EAD6B8]">
            {order.items.map((item) => (
              <li key={item.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-bold text-sm sm:text-base">
                      {item.quantity}x {item.menu_name_snapshot}
                    </p>
                    <p className="text-xs text-[#7A4B35]">
                      @ {formatRupiah(item.price_at_order)}
                    </p>
                  </div>
                  <span className="font-bold text-sm sm:text-base shrink-0">
                    {formatRupiah(item.price_at_order * item.quantity)}
                  </span>
                </div>
                {item.custom_note && (
                  <p className="text-xs font-medium bg-[#FDEFD3] rounded-lg px-2.5 py-1.5 text-[#6F2F14]">
                    Catatan: {item.custom_note}
                  </p>
                )}
              </li>
            ))}
          </ul>

          <div className="pt-3 border-t border-[#EAD6B8] flex items-center justify-between">
            <span className="font-bold text-base">Total</span>
            <span className="font-extrabold text-xl">{formatRupiah(order.total_amount)}</span>
          </div>
        </section>

        <Link
          to={`/?table=${order.table_number}`}
          className="w-full min-h-[50px] rounded-full bg-white border border-[#D8BFA0] inline-flex items-center justify-center font-bold text-sm"
        >
          Buat Pesanan Tambahan untuk Meja {order.table_number}
        </Link>
      </main>
    </div>
  );
}
