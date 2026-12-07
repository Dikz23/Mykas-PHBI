function formatExportDate(dateStr) {
  if (!dateStr) return '-';
  return String(dateStr).slice(0, 10);
}

function translateStatus(status) {
  if (status === 'approved') return 'Disetujui';
  if (status === 'rejected') return 'Ditolak';
  return 'Menunggu';
}

function buildSpreadsheetRows(transactions) {
  let totalIncome = 0;
  let totalExpense = 0;

  const rows = transactions.map((tx, idx) => {
    const amount = Number(tx.amount || 0);
    const isIncome = tx.type === 'income';
    if (isIncome) {
      totalIncome += amount;
    } else {
      totalExpense += amount;
    }

    return [
      idx + 1,
      formatExportDate(tx.transaction_date),
      tx.user_name || '-',
      tx.category_name || '-',
      tx.description || '-',
      isIncome ? 'Pemasukan' : 'Pengeluaran',
      translateStatus(tx.status),
      isIncome ? amount : 0,
      isIncome ? 0 : amount,
      isIncome ? amount : -amount,
    ];
  });

  return {
    rows,
    totalIncome,
    totalExpense,
    netBalance: totalIncome - totalExpense,
  };
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsvFile(headers, rows, totals, filename, metaLine) {
  const csvLines = [
    [escapeCsvCell('Laporan Keuangan PHBI Kas')].join(','),
    [escapeCsvCell(metaLine)].join(','),
    '',
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
    '',
    ['', '', '', '', '', '', 'Total Pemasukan', totals.totalIncome, '', ''].map(escapeCsvCell).join(','),
    ['', '', '', '', '', '', 'Total Pengeluaran', '', totals.totalExpense, ''].map(escapeCsvCell).join(','),
    ['', '', '', '', '', '', 'Saldo Bersih', '', '', totals.netBalance].map(escapeCsvCell).join(','),
  ];

  const blob = new Blob([`\uFEFF${csvLines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function exportTransactionsToSpreadsheet(transactions, options = {}) {
  if (!Array.isArray(transactions) || transactions.length === 0) {
    showToast('Tidak ada data transaksi untuk diexport.', 'error');
    return;
  }

  const {
    format = 'xlsx',
    filenamePrefix = 'PHBI-Kas-Transaksi',
    periodLabel = 'Semua Periode',
    statusLabel = 'Semua Status',
  } = options;

  const today = new Date().toISOString().slice(0, 10);
  const safePrefix = filenamePrefix.replace(/[^a-zA-Z0-9_-]/g, '-');
  const exportedAt = new Date().toLocaleString('id-ID');
  const metaLine = `Periode: ${periodLabel} | Status: ${statusLabel} | Diekspor: ${exportedAt}`;

  const headers = [
    'No',
    'Tanggal',
    'Penginput',
    'Kategori',
    'Keterangan',
    'Tipe',
    'Status',
    'Pemasukan (Rp)',
    'Pengeluaran (Rp)',
    'Nominal Bersih (Rp)',
  ];

  const { rows, totalIncome, totalExpense, netBalance } = buildSpreadsheetRows(transactions);
  const totals = { totalIncome, totalExpense, netBalance };

  if (format === 'xlsx' && typeof XLSX !== 'undefined') {
    const sheetData = [
      ['Laporan Keuangan PHBI Kas'],
      [metaLine],
      [],
      headers,
      ...rows,
      [],
      ['', '', '', '', '', '', 'Total Pemasukan', totalIncome, '', ''],
      ['', '', '', '', '', '', 'Total Pengeluaran', '', totalExpense, ''],
      ['', '', '', '', '', '', 'Saldo Bersih', '', '', netBalance],
    ];

    const ws = XLSX.utils.aoa_to_sheet(sheetData);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 13 },
      { wch: 20 },
      { wch: 22 },
      { wch: 32 },
      { wch: 14 },
      { wch: 14 },
      { wch: 18 },
      { wch: 18 },
      { wch: 20 },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Transaksi');
    XLSX.writeFile(wb, `${safePrefix}_${today}.xlsx`);
    showToast(`Berhasil mengexport ${transactions.length} transaksi ke Excel (.xlsx).`);
    return;
  }

  downloadCsvFile(headers, rows, totals, `${safePrefix}_${today}.csv`, metaLine);
  const suffix = format === 'xlsx' ? 'CSV (fallback offline)' : 'CSV (.csv)';
  showToast(`Berhasil mengexport ${transactions.length} transaksi ke ${suffix}.`);
}
