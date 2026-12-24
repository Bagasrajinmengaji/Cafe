import { useCallback, useEffect, useState } from 'react';
import { apiFetch, formatRupiah, formatTime } from '../lib/api.js';
import {
  downloadSummaryCsv,
  downloadSummaryExcel,
  getTodayJakarta,
} from '../lib/cashierTools.js';

export default function DailySummaryTab({ onUnauthorized }) {
  const [selectedDate, setSelectedDate] = useState(getTodayJakarta);
  const [summaryData, setSummaryData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exportingExcel, setExportingExcel] = useState(false);

  const loadSummary = useCallback(
    async (dateStr) => {
      setLoading(true);
      setError('');
      try {
        const data = await apiFetch(`/api/orders/summary?date=${encodeURIComponent(dateStr)}`);
        setSummaryData(data);
      } catch (err) {
        if (err.status === 401) {
          onUnauthorized();
          return;
        }
        setError(err.message || 'Gagal memuat rekap penjualan harian.');
      } finally {
        setLoading(false);
      }
    },
    [onUnauthorized]
  );

  useEffect(() => {
    loadSummary(selectedDate);
  }, [selectedDate, loadSummary]);

  const summary = summaryData?.summary;
  const orders = summaryData?.orders || [];

  async function handleExportExcel() {
    if (!summary || orders.length === 0 || exportingExcel) return;
    setExportingExcel(true);
    try {
      await downloadSummaryExcel(selectedDate, summary, orders);
    } catch {
      setError('Gagal membuat file Excel. Coba lagi atau gunakan unduh CSV.');
    } finally {
      setExportingExcel(false);
    }
  }

  return (
    <section className="space-y-5">
      <div className="bg-white rounded-2xl border border-[#EAD6B8] px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold leading-tight">Rekap Penjualan Harian</h2>
          <p className="text-xs sm:text-sm text-[#7A4B35]">
            Cocokkan uang tunai di laci dan transaksi online yang berstatus lunas pada tanggal pilihan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label htmlFor="summary-date" className="text-sm font-semibold">
            Tanggal:
          </label>
          <input
            id="summary-date"
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="min-h-11 rounded-xl border border-[#D8BFA0] px-3 text-sm font-semibold bg-white"
          />
          <button
            type="button"
            onClick={() => loadSummary(selectedDate)}
            className="min-h-11 px-4 rounded-xl border border-[#D8BFA0] text-sm font-semibold cursor-pointer"
          >
            Segarkan
          </button>
          <button
            type="button"
            disabled={!summary || orders.length === 0 || exportingExcel}
            onClick={handleExportExcel}
            className="min-h-11 px-5 rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] disabled:bg-[#EFE3CE] disabled:text-[#6B5344] text-[#6F2F14] font-bold text-sm cursor-pointer"
          >
            {exportingExcel ? 'Menyiapkan Excel...' : 'Unduh Excel (.xlsx)'}
          </button>
          <button
            type="button"
            disabled={!summary || orders.length === 0}
            onClick={() => downloadSummaryCsv(selectedDate, summary, orders)}
            className="min-h-11 px-4 rounded-xl border border-[#6F2F14] disabled:border-[#D8BFA0] disabled:text-[#7A4B35] text-[#6F2F14] font-bold text-xs sm:text-sm cursor-pointer"
          >
            CSV
          </button>
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-[#EAD6B8] p-8 text-center">
          <p className="font-semibold">Memuat rekap transaksi tanggal {selectedDate}...</p>
        </div>
      ) : error ? (
        <div className="bg-white rounded-2xl border border-[#EAD6B8] p-8 text-center space-y-3">
          <p className="font-semibold text-[#991B1B]">{error}</p>
          <button
            type="button"
            onClick={() => loadSummary(selectedDate)}
            className="min-h-11 px-5 rounded-full bg-[#FFC93C] text-[#6F2F14] font-bold text-sm cursor-pointer"
          >
            Coba Muat Ulang
          </button>
        </div>
      ) : (
        <>
          {/* Real database totals only (no fabricated deltas) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white rounded-2xl border-2 border-[#6F2F14] p-5 space-y-1">
              <p className="text-xs font-semibold text-[#7A4B35]">
                Total Uang Tunai di Laci ({summary.cash_count} pesanan)
              </p>
              <p className="text-2xl font-extrabold">{formatRupiah(summary.cash_total)}</p>
            </div>

            <div className="bg-white rounded-2xl border border-[#EAD6B8] p-5 space-y-1">
              <p className="text-xs font-semibold text-[#7A4B35]">
                Total Pembayaran Online ({summary.online_count} pesanan)
              </p>
              <p className="text-2xl font-extrabold">{formatRupiah(summary.online_total)}</p>
            </div>

            <div className="bg-white rounded-2xl border border-[#EAD6B8] p-5 space-y-1">
              <p className="text-xs font-semibold text-[#7A4B35]">
                Total Penjualan Lunas ({summary.paid_count} pesanan)
              </p>
              <p className="text-2xl font-extrabold">{formatRupiah(summary.grand_total)}</p>
              {(summary.unpaid_count > 0 || summary.cancelled_count > 0) && (
                <p className="text-xs text-[#7A4B35] pt-1">
                  Di luar rekap: {summary.unpaid_count} belum dibayar, {summary.cancelled_count} dibatalkan.
                </p>
              )}
            </div>
          </div>

          {orders.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#EAD6B8] p-8 text-center space-y-1.5">
              <p className="font-bold text-lg">Belum ada transaksi lunas pada {selectedDate}.</p>
              <p className="text-sm text-[#7A4B35]">
                Pilih tanggal lain di atas atau selesaikan pembayaran pesanan di tab Antrean Pesanan.
              </p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-[#EAD6B8] overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#EAD6B8] bg-[#FFF8EB] text-xs font-bold text-[#7A4B35]">
                    <th className="py-3 px-4">Kode Pesanan</th>
                    <th className="py-3 px-4">Meja</th>
                    <th className="py-3 px-4">Metode</th>
                    <th className="py-3 px-4">Status Dapur</th>
                    <th className="py-3 px-4">Waktu Lunas</th>
                    <th className="py-3 px-4 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAD6B8]">
                  {orders.map((o) => (
                    <tr key={o.order_code}>
                      <td className="py-3 px-4 font-bold">{o.order_code}</td>
                      <td className="py-3 px-4">Meja {o.table_number}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2.5 py-0.5 rounded-md text-xs font-bold ${
                            o.payment_method === 'CASH'
                              ? 'bg-[#FEF3C7] text-[#78350F]'
                              : 'bg-[#DCFCE7] text-[#14532D]'
                          }`}
                        >
                          {o.payment_method === 'CASH' ? 'TUNAI' : `ONLINE (${o.payment_type})`}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold">{o.order_status}</td>
                      <td className="py-3 px-4 text-xs text-[#7A4B35]">
                        {formatTime(o.paid_at || o.created_at)}
                      </td>
                      <td className="py-3 px-4 text-right font-extrabold">
                        {formatRupiah(o.total_amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
