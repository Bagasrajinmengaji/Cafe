export function getTodayJakarta() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function formatDateTimeJakarta(isoString) {
  if (!isoString) return '-';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return String(isoString);
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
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

function triggerFileDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function escapeCsvCell(val) {
  const s = String(val ?? '');
  if (/[;"\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function downloadSummaryCsv(date, summary, orders) {
  const header = [
    'No',
    'Kode Pesanan',
    'Meja',
    'Metode Bayar',
    'Channel',
    'Status Dapur',
    'Waktu Pesan',
    'Waktu Lunas',
    'Total (IDR)',
  ];

  const rows = orders.map((o, idx) => [
    idx + 1,
    o.order_code,
    `Meja ${o.table_number}`,
    o.payment_method === 'CASH' ? 'Tunai' : 'Online',
    (o.payment_type || '').toUpperCase(),
    o.order_status,
    formatDateTimeJakarta(o.created_at),
    formatDateTimeJakarta(o.paid_at || o.created_at),
    o.total_amount,
  ]);

  rows.push([]);
  rows.push(['RINGKASAN PENJUALAN', `Tanggal ${date}`, '', '', '', '', '', 'Jumlah', 'Nominal (IDR)']);
  rows.push(['Tunai di Kasir', '', '', '', '', '', '', `${summary.cash_count} pesanan`, summary.cash_total]);
  rows.push(['Pembayaran Online', '', '', '', '', '', '', `${summary.online_count} pesanan`, summary.online_total]);
  rows.push(['TOTAL LUNAS', '', '', '', '', '', '', `${summary.paid_count} pesanan`, summary.grand_total]);

  // Semicolon separator + sep=; hint so Indonesian & English Excel both split columns cleanly
  const body = [header, ...rows].map((row) => row.map(escapeCsvCell).join(';')).join('\r\n');
  const csvContent = `\uFEFFsep=;\r\n${body}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerFileDownload(blob, `rekap-cafenan23-${date}.csv`);
}

export async function downloadSummaryExcel(date, summary, orders) {
  const mod = await import('exceljs/dist/exceljs.min.js');
  const ExcelJS = mod.default || mod || window.ExcelJS;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Cafenan 23';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(`Rekap ${date}`, {
    views: [{ state: 'frozen', ySplit: 5 }],
  });

  const thinBorder = {
    top: { style: 'thin', color: { argb: 'FFD8BFA0' } },
    left: { style: 'thin', color: { argb: 'FFD8BFA0' } },
    bottom: { style: 'thin', color: { argb: 'FFD8BFA0' } },
    right: { style: 'thin', color: { argb: 'FFD8BFA0' } },
  };

  sheet.columns = [
    { key: 'no', width: 6 },
    { key: 'code', width: 24 },
    { key: 'table', width: 12 },
    { key: 'method', width: 14 },
    { key: 'channel', width: 14 },
    { key: 'status', width: 14 },
    { key: 'created', width: 22 },
    { key: 'paid', width: 22 },
    { key: 'total', width: 18 },
  ];

  // Title banner
  sheet.mergeCells('A1:I1');
  const titleCell = sheet.getCell('A1');
  titleCell.value = 'LAPORAN PENJUALAN HARIAN - CAFENAN 23';
  titleCell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FFFDEFD3' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF6F2F14' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
  sheet.getRow(1).height = 30;

  // Subtitle row
  sheet.mergeCells('A2:I2');
  const subCell = sheet.getCell('A2');
  subCell.value = `Tanggal Laporan: ${date}  |  Dicetak: ${formatDateTimeJakarta(new Date().toISOString())}`;
  subCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF6F2F14' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDEFD3' } };
  subCell.alignment = { vertical: 'middle', horizontal: 'center' };
  sheet.getRow(2).height = 20;

  // Blank spacer row
  sheet.getRow(3).height = 8;

  // Summary bar (Row 4)
  sheet.mergeCells('A4:C4');
  sheet.getCell('A4').value = `Tunai (${summary.cash_count} pesanan): Rp ${summary.cash_total.toLocaleString('id-ID')}`;
  sheet.getCell('A4').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
  sheet.getCell('A4').font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF78350F' } };
  sheet.getCell('A4').alignment = { vertical: 'middle', horizontal: 'center' };

  sheet.mergeCells('D4:F4');
  sheet.getCell('D4').value = `Online (${summary.online_count} pesanan): Rp ${summary.online_total.toLocaleString('id-ID')}`;
  sheet.getCell('D4').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
  sheet.getCell('D4').font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF14532D' } };
  sheet.getCell('D4').alignment = { vertical: 'middle', horizontal: 'center' };

  sheet.mergeCells('G4:I4');
  sheet.getCell('G4').value = `Total Lunas (${summary.paid_count} pesanan): Rp ${summary.grand_total.toLocaleString('id-ID')}`;
  sheet.getCell('G4').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC93C' } };
  sheet.getCell('G4').font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF6F2F14' } };
  sheet.getCell('G4').alignment = { vertical: 'middle', horizontal: 'center' };
  sheet.getRow(4).height = 26;
  for (let c = 1; c <= 9; c += 1) {
    sheet.getRow(4).getCell(c).border = thinBorder;
  }

  // Table header (Row 5)
  const headers = [
    'No',
    'Kode Pesanan',
    'Meja',
    'Metode Bayar',
    'Channel',
    'Status Dapur',
    'Waktu Pesan',
    'Waktu Lunas',
    'Total (Rp)',
  ];
  const headerRow = sheet.getRow(5);
  headerRow.values = headers;
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF6F2F14' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = thinBorder;
  });

  // Transaction rows
  orders.forEach((o, idx) => {
    const row = sheet.addRow([
      idx + 1,
      o.order_code,
      `Meja ${o.table_number}`,
      o.payment_method === 'CASH' ? 'Tunai' : 'Online',
      (o.payment_type || '-').toUpperCase(),
      o.order_status,
      formatDateTimeJakarta(o.created_at),
      formatDateTimeJakarta(o.paid_at || o.created_at),
      Number(o.total_amount || 0),
    ]);
    row.height = 22;
    const isEven = idx % 2 === 1;
    const baseFill = isEven ? 'FFFFF8EB' : 'FFFFFFFF';

    row.eachCell((cell, colNumber) => {
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF3B1A0B' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: baseFill } };
      cell.border = thinBorder;
      if (colNumber === 1 || colNumber === 3 || colNumber === 4 || colNumber === 5 || colNumber === 6) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else if (colNumber === 9) {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = '"Rp "#,##0';
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF6F2F14' } };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      }
    });

    // Color-code payment method cell
    const methodCell = row.getCell(4);
    if (o.payment_method === 'CASH') {
      methodCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
      methodCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF78350F' } };
    } else {
      methodCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
      methodCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF14532D' } };
    }
  });

  // Grand total footer row with real Excel SUM formula
  const lastDataRow = 5 + orders.length;
  const totalRow = sheet.addRow([
    '',
    'TOTAL PENJUALAN LUNAS',
    '',
    '',
    '',
    '',
    '',
    `${summary.paid_count} pesanan`,
    orders.length > 0 ? { formula: `SUM(I6:I${lastDataRow})`, result: summary.grand_total } : 0,
  ]);
  totalRow.height = 26;
  sheet.mergeCells(`B${totalRow.number}:G${totalRow.number}`);
  totalRow.eachCell((cell, colNumber) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDEFD3' } };
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF6F2F14' } };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF6F2F14' } },
      bottom: { style: 'medium', color: { argb: 'FF6F2F14' } },
      left: { style: 'thin', color: { argb: 'FFD8BFA0' } },
      right: { style: 'thin', color: { argb: 'FFD8BFA0' } },
    };
    if (colNumber === 9) {
      cell.alignment = { vertical: 'middle', horizontal: 'right' };
      cell.numFmt = '"Rp "#,##0';
    } else if (colNumber === 8) {
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    } else {
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
    }
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerFileDownload(blob, `laporan-cafenan23-${date}.xlsx`);
}
