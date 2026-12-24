import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { TABLE_LIST } from '../lib/api.js';

export default function QrTablesTab({ onPrintAllQr }) {
  const [baseUrl, setBaseUrl] = useState(() => window.location.origin);
  const [qrItems, setQrItems] = useState([]);
  const [generating, setGenerating] = useState(true);
  const [genError, setGenError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const cleanBase = baseUrl.trim().replace(/\/+$/, '');

    async function buildAllQr() {
      if (!/^https?:\/\/.+/.test(cleanBase)) {
        setGenError('Alamat server harus diawali http:// atau https://');
        setQrItems([]);
        setGenerating(false);
        return;
      }

      setGenerating(true);
      setGenError('');
      try {
        const list = await Promise.all(
          TABLE_LIST.map(async (table) => {
            const url = `${cleanBase}/?table=${table}`;
            const dataUrl = await QRCode.toDataURL(url, {
              width: 320,
              margin: 2,
              color: {
                dark: '#6F2F14',
                light: '#FFFFFF',
              },
            });
            return { table, url, dataUrl };
          })
        );
        if (!cancelled) {
          setQrItems(list);
        }
      } catch {
        if (!cancelled) {
          setGenError('Gagal membuat gambar QR Code. Periksa alamat server lalu coba lagi.');
        }
      } finally {
        if (!cancelled) setGenerating(false);
      }
    }

    buildAllQr();
    return () => {
      cancelled = true;
    };
  }, [baseUrl]);

  return (
    <section className="space-y-4">
      <div className="bg-white rounded-2xl border border-[#EAD6B8] px-5 py-4 flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2 flex-1 min-w-64">
          <div>
            <h2 className="text-2xl font-extrabold leading-tight">Generator & Cetak QR Meja</h2>
            <p className="text-xs sm:text-sm text-[#7A4B35]">
              QR otomatis mengikuti alamat server saat ini (termasuk saat pindah IP atau port VPS).
            </p>
          </div>
          <div className="max-w-md">
            <label htmlFor="qr-base-url" className="block text-xs font-semibold mb-1">
              Alamat Server Pelanggan (Base URL)
            </label>
            <input
              id="qr-base-url"
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="http://192.168.1.10:8080"
              className="w-full min-h-11 rounded-xl border border-[#D8BFA0] px-3 text-sm bg-white"
            />
          </div>
        </div>

        <button
          type="button"
          disabled={generating || qrItems.length === 0}
          onClick={() => onPrintAllQr(qrItems)}
          className="min-h-11.5 px-5 rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] disabled:bg-[#EFE3CE] disabled:text-[#6B5344] text-[#6F2F14] font-bold text-sm cursor-pointer"
        >
          Cetak Semua QR ({qrItems.length} Meja)
        </button>
      </div>

      {genError ? (
        <div
          role="alert"
          className="rounded-xl bg-[#FEE2E2] border border-[#FCA5A5] p-4 text-sm font-semibold text-[#991B1B]"
        >
          {genError}
        </div>
      ) : generating ? (
        <div className="bg-white rounded-2xl border border-[#EAD6B8] p-8 text-center">
          <p className="font-semibold">Membuat QR Code untuk {TABLE_LIST.length} meja...</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-5 gap-4">
          {qrItems.map((item) => (
            <article
              key={item.table}
              className="bg-white rounded-2xl border border-[#EAD6B8] p-4 flex flex-col items-center text-center space-y-2.5"
            >
              <span className="px-3 py-1 rounded-xl bg-[#6F2F14] text-[#FDEFD3] font-extrabold text-sm">
                Meja {item.table}
              </span>
              <img
                src={item.dataUrl}
                alt={`QR Code Meja ${item.table}`}
                className="w-36 h-36 rounded-xl border border-[#EAD6B8] bg-white"
              />
              <p className="text-xs text-[#7A4B35] break-all leading-snug">{item.url}</p>
              <a
                href={item.dataUrl}
                download={`cafenan23-meja-${item.table}.png`}
                className="w-full min-h-11 px-3 rounded-xl bg-[#FDEFD3] border border-[#D8BFA0] inline-flex items-center justify-center text-xs font-bold text-[#6F2F14]"
              >
                Unduh PNG
              </a>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
