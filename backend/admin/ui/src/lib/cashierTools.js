export function getTodayJakarta() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

// Two-tone chime via Web Audio API (zero audio file dependencies)
export function playNewOrderChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [
      { freq: 880, start: 0, duration: 0.14 },
      { freq: 1174.66, start: 0.14, duration: 0.22 },
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);
      gain.gain.setValueAtTime(0.001, now + note.start);
      gain.gain.exponentialRampToValueAtTime(0.18, now + note.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + note.start + note.duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.duration + 0.02);
    }

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 500);
  } catch {
    // Ignore autoplay restriction before user interaction
  }
}

function escapeCsvCell(val) {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function downloadSummaryCsv(date, summary, orders) {
  const header = [
    'Tanggal',
    'Kode Pesanan',
    'Meja',
    'Metode Bayar',
    'Tipe Pembayaran',
    'Status Dapur',
    'Total (IDR)',
    'Waktu Dibuat',
    'Waktu Lunas',
  ];

  const rows = orders.map((o) => [
    date,
    o.order_code,
    `Meja ${o.table_number}`,
    o.payment_method,
    o.payment_type || '',
    o.order_status,
    o.total_amount,
    o.created_at || '',
    o.paid_at || '',
  ]);

  rows.push([]);
  rows.push(['RINGKASAN', `Tanggal ${date}`, '', '', '', '', '', '', '']);
  rows.push(['Total Pesanan Lunas', summary.paid_count, '', '', '', '', summary.grand_total, '', '']);
  rows.push(['Tunai di Kasir', summary.cash_count, '', '', '', '', summary.cash_total, '', '']);
  rows.push(['Pembayaran Online', summary.online_count, '', '', '', '', summary.online_total, '', '']);

  const csvContent =
    '\uFEFF' + [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `rekap-cafenan23-${date}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
