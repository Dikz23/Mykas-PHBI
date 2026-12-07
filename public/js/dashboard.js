let allCategories = [];
let currentTransactions = [];
let latestSummary = null;
let currentUser = null;
let useCustomCategory = false;
let activeStatusTab = 'approved';
let monthlyChartInstance = null;
let categoryChartInstance = null;

function todayISO() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

function populateCategorySelect(selectEl, type, selectedId = null) {
  const filtered = allCategories.filter((c) => c.type === type);
  selectEl.innerHTML = '';

  if (filtered.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Belum ada kategori - ketik kategori sendiri';
    selectEl.appendChild(opt);
    return;
  }

  filtered.forEach((cat) => {
    const opt = document.createElement('option');
    opt.value = cat.id;
    opt.textContent = cat.is_custom ? `${cat.name} (Kustom)` : cat.name;
    if (selectedId && Number(selectedId) === Number(cat.id)) {
      opt.selected = true;
    }
    selectEl.appendChild(opt);
  });
}

function renderCustomCategoryList() {
  const container = document.getElementById('customCatList');
  const customs = allCategories.filter((c) => c.is_custom);
  container.innerHTML = '';

  if (customs.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'text-muted';
    empty.textContent = 'Belum ada kategori buatan sendiri.';
    container.appendChild(empty);
    return;
  }

  customs.forEach((cat) => {
    const badge = document.createElement('span');
    badge.className = `badge ${cat.type === 'income' ? 'badge-income' : 'badge-expense'}`;
    badge.style.padding = '0.35rem 0.65rem';

    const label = document.createElement('span');
    label.textContent = `${cat.name} (${cat.type === 'income' ? '+' : '-'})`;

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    delBtn.title = 'Hapus kategori';
    delBtn.style.cssText = 'border:none;background:transparent;cursor:pointer;display:inline-flex;align-items:center;margin-left:4px;color:inherit;';
    delBtn.addEventListener('click', () => deleteCustomCategory(cat.id));

    badge.appendChild(label);
    badge.appendChild(delBtn);
    container.appendChild(badge);
  });
}

async function deleteCustomCategory(id) {
  try {
    await apiFetch(`/api/categories/${id}`, { method: 'DELETE' });
    showToast('Kategori berhasil dihapus.');
    await loadCategories();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function loadCategories() {
  const data = await apiFetch('/api/categories');
  allCategories = data.categories || [];
  const activeType = document.getElementById('txType').value;
  populateCategorySelect(document.getElementById('txCategory'), activeType);
  renderCustomCategoryList();
}

function renderMonthlyChart(monthly) {
  const ctx = document.getElementById('monthlyChart').getContext('2d');
  if (monthlyChartInstance) {
    monthlyChartInstance.destroy();
  }

  const labels = monthly.map((m) => m.month);
  const incomes = monthly.map((m) => m.income);
  const expenses = monthly.map((m) => m.expense);

  monthlyChartInstance = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: labels.length ? labels : ['Belum ada data'],
      datasets: [
        {
          label: 'Pemasukan',
          data: incomes.length ? incomes : [0],
          backgroundColor: '#2563eb',
          borderRadius: 6,
        },
        {
          label: 'Pengeluaran',
          data: expenses.length ? expenses : [0],
          backgroundColor: '#e11d48',
          borderRadius: 6,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom' } },
      scales: {
        y: {
          beginAtZero: true,
          ticks: {
            callback: (val) => `Rp ${Number(val).toLocaleString('id-ID')}`,
          },
        },
      },
    },
  });
}

function renderCategoryChart() {
  if (!latestSummary) return;
  const selectedType = document.getElementById('catChartType').value;
  const items = latestSummary.by_category.filter((c) => c.type === selectedType);

  const ctx = document.getElementById('categoryChart').getContext('2d');
  if (categoryChartInstance) {
    categoryChartInstance.destroy();
  }

  const hasData = items.length > 0;
  categoryChartInstance = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: hasData ? items.map((i) => i.name) : ['Belum ada data'],
      datasets: [
        {
          data: hasData ? items.map((i) => i.total) : [1],
          backgroundColor: hasData ? items.map((i) => i.color || '#2563eb') : ['#dbeafe'],
          borderWidth: 1,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom' },
        tooltip: {
          callbacks: {
            label: (ctxItem) => {
              if (!hasData) return 'Belum ada transaksi disetujui';
              return `${ctxItem.label}: ${formatRupiah(ctxItem.raw)}`;
            },
          },
        },
      },
    },
  });
}

async function loadSummary() {
  const month = document.getElementById('filterMonth').value;
  const qs = month ? `?month=${encodeURIComponent(month)}` : '';
  const data = await apiFetch(`/api/transactions/summary${qs}`);
  latestSummary = data;

  document.getElementById('kpiBalance').textContent = formatRupiah(data.totals.balance);
  document.getElementById('kpiIncome').textContent = formatRupiah(data.totals.total_income);
  document.getElementById('kpiExpense').textContent = formatRupiah(data.totals.total_expense);
  document.getElementById('pendingBadgeCount').textContent = data.totals.pending_count || 0;

  renderMonthlyChart(data.monthly || []);
  renderCategoryChart();
}

function statusBadge(status) {
  const badge = document.createElement('span');
  if (status === 'approved') {
    badge.className = 'badge badge-approved';
    badge.textContent = 'Disetujui';
  } else if (status === 'rejected') {
    badge.className = 'badge badge-rejected';
    badge.textContent = 'Ditolak';
  } else {
    badge.className = 'badge badge-pending';
    badge.textContent = 'Menunggu Admin';
  }
  return badge;
}

function renderTransactionsTable() {
  const tbody = document.getElementById('txTableBody');
  tbody.innerHTML = '';

  if (currentTransactions.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 8;
    td.className = 'text-muted';
    td.textContent =
      activeStatusTab === 'pending'
        ? 'Tidak ada transaksi yang menunggu persetujuan admin.'
        : activeStatusTab === 'rejected'
        ? 'Tidak ada transaksi yang ditolak.'
        : 'Belum ada transaksi yang disetujui pada periode ini.';
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  currentTransactions.forEach((tx) => {
    const tr = document.createElement('tr');

    const tdDate = document.createElement('td');
    tdDate.textContent = formatDate(tx.transaction_date);

    const tdUser = document.createElement('td');
    tdUser.style.fontWeight = '600';
    tdUser.textContent = tx.user_name || '-';

    const tdCat = document.createElement('td');
    const dot = document.createElement('span');
    dot.style.cssText = `display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;background:${tx.category_color || '#2563eb'}`;
    tdCat.appendChild(dot);
    tdCat.appendChild(document.createTextNode(tx.category_name));

    const tdDesc = document.createElement('td');
    tdDesc.textContent = tx.description || '-';

    const tdType = document.createElement('td');
    const typeBadge = document.createElement('span');
    typeBadge.className = `badge ${tx.type === 'income' ? 'badge-income' : 'badge-expense'}`;
    typeBadge.textContent = tx.type === 'income' ? 'Pemasukan' : 'Pengeluaran';
    tdType.appendChild(typeBadge);

    const tdStatus = document.createElement('td');
    tdStatus.appendChild(statusBadge(tx.status));

    const tdAmount = document.createElement('td');
    tdAmount.style.cssText = `text-align:right;font-weight:700;color:${tx.type === 'income' ? '#0284c7' : '#e11d48'}`;
    tdAmount.textContent = `${tx.type === 'income' ? '+' : '-'} ${formatRupiah(tx.amount)}`;

    const tdActions = document.createElement('td');
    tdActions.style.textAlign = 'right';
    tdActions.style.whiteSpace = 'nowrap';

    if (currentUser && Number(tx.user_id) === Number(currentUser.id)) {
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-outline btn-sm btn-pill';
      editBtn.textContent = 'Edit';
      editBtn.style.marginRight = '0.35rem';
      editBtn.addEventListener('click', () => openEditModal(tx));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger btn-sm btn-pill';
      delBtn.textContent = 'Hapus';
      delBtn.addEventListener('click', () => deleteTransaction(tx.id));

      tdActions.appendChild(editBtn);
      tdActions.appendChild(delBtn);
    } else {
      const lockNote = document.createElement('span');
      lockNote.className = 'text-muted';
      lockNote.textContent = 'Kas Bersama';
      tdActions.appendChild(lockNote);
    }

    tr.append(tdDate, tdUser, tdCat, tdDesc, tdType, tdStatus, tdAmount, tdActions);
    tbody.appendChild(tr);
  });
}

async function loadTransactions() {
  const params = new URLSearchParams();
  params.set('status', activeStatusTab);
  const month = document.getElementById('filterMonth').value;
  const type = document.getElementById('filterType').value;
  const search = document.getElementById('filterSearch').value.trim();

  if (month) params.set('month', month);
  if (type) params.set('type', type);
  if (search) params.set('search', search);

  const data = await apiFetch(`/api/transactions?${params.toString()}`);
  currentTransactions = data.transactions || [];
  renderTransactionsTable();
}

async function refreshAll() {
  await Promise.all([loadCategories(), loadSummary(), loadTransactions()]);
}

function setTxType(type) {
  document.getElementById('txType').value = type;
  const btnIn = document.getElementById('btnTypeIncome');
  const btnEx = document.getElementById('btnTypeExpense');

  if (type === 'income') {
    btnIn.className = 'type-btn active-income';
    btnEx.className = 'type-btn';
  } else {
    btnIn.className = 'type-btn';
    btnEx.className = 'type-btn active-expense';
  }
  populateCategorySelect(document.getElementById('txCategory'), type);
}

function openEditModal(tx) {
  document.getElementById('editTxId').value = tx.id;
  document.getElementById('editTxType').value = tx.type;
  populateCategorySelect(document.getElementById('editTxCategory'), tx.type, tx.category_id);
  document.getElementById('editTxAmount').value = tx.amount;
  document.getElementById('editTxDate').value = String(tx.transaction_date).slice(0, 10);
  document.getElementById('editTxDesc').value = tx.description || '';
  document.getElementById('editModal').classList.add('open');
}

async function deleteTransaction(id) {
  if (!confirm('Hapus transaksi ini?')) return;
  try {
    await apiFetch(`/api/transactions/${id}`, { method: 'DELETE' });
    showToast('Transaksi berhasil dihapus.');
    await Promise.all([loadSummary(), loadTransactions()]);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  const user = await requireAuth();
  if (!user) return;
  currentUser = user;

  document.getElementById('navUserName').textContent = user.name;
  document.getElementById('dropdownUserName').textContent = user.name;
  document.getElementById('dropdownUserEmail').textContent = user.email;

  const userDropdown = document.getElementById('userDropdown');
  const userMenuBtn = document.getElementById('userMenuBtn');
  const userDropdownMenu = document.getElementById('userDropdownMenu');

  userMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = userDropdownMenu.classList.toggle('open');
    userMenuBtn.setAttribute('aria-expanded', String(isOpen));
  });

  document.addEventListener('click', (e) => {
    if (!userDropdown.contains(e.target)) {
      userDropdownMenu.classList.remove('open');
      userMenuBtn.setAttribute('aria-expanded', 'false');
    }
  });

  document.getElementById('logoutBtn').addEventListener('click', logout);
  document.getElementById('txDate').value = todayISO();

  document.getElementById('btnTypeIncome').addEventListener('click', () => setTxType('income'));
  document.getElementById('btnTypeExpense').addEventListener('click', () => setTxType('expense'));

  document.querySelectorAll('.sub-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      activeStatusTab = tab.dataset.status;
      document.querySelectorAll('.sub-tab').forEach((t) => t.classList.toggle('active', t === tab));
      loadTransactions();
    });
  });

  const toggleCustomBtn = document.getElementById('toggleCustomCatBtn');
  const customInput = document.getElementById('txCustomCategory');
  const catSelect = document.getElementById('txCategory');

  toggleCustomBtn.addEventListener('click', () => {
    useCustomCategory = !useCustomCategory;
    if (useCustomCategory) {
      customInput.classList.remove('hidden');
      catSelect.classList.add('hidden');
      toggleCustomBtn.textContent = 'Pilih dari Daftar';
      customInput.focus();
    } else {
      customInput.classList.add('hidden');
      catSelect.classList.remove('hidden');
      customInput.value = '';
      toggleCustomBtn.textContent = '+ Isi Kategori Sendiri';
    }
  });

  document.getElementById('txForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const payload = {
        type: document.getElementById('txType').value,
        amount: Number(document.getElementById('txAmount').value),
        transaction_date: document.getElementById('txDate').value,
        description: document.getElementById('txDescription').value,
      };

      if (useCustomCategory) {
        const customName = customInput.value.trim();
        if (!customName) {
          showToast('Silakan ketik nama kategori baru.', 'error');
          return;
        }
        payload.custom_category_name = customName;
      } else {
        payload.category_id = Number(catSelect.value);
      }

      const res = await apiFetch('/api/transactions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      showToast(res.message || 'Transaksi dikirim dan menunggu persetujuan admin.');
      document.getElementById('txAmount').value = '';
      document.getElementById('txDescription').value = '';
      if (useCustomCategory) {
        toggleCustomBtn.click();
      }
      await refreshAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('customCatForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/categories', {
        method: 'POST',
        body: JSON.stringify({
          type: document.getElementById('newCatType').value,
          name: document.getElementById('newCatName').value,
        }),
      });
      document.getElementById('newCatName').value = '';
      showToast('Kategori kustom ditambahkan!');
      await loadCategories();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('filterMonth').addEventListener('change', () => {
    loadSummary();
    loadTransactions();
  });
  document.getElementById('resetMonthBtn').addEventListener('click', () => {
    document.getElementById('filterMonth').value = '';
    loadSummary();
    loadTransactions();
  });
  document.getElementById('filterType').addEventListener('change', loadTransactions);
  document.getElementById('filterSearch').addEventListener('input', loadTransactions);
  document.getElementById('catChartType').addEventListener('change', renderCategoryChart);

  const handleDashboardExport = (format) => {
    const monthVal = document.getElementById('filterMonth').value;
    const statusMap = {
      approved: 'Disetujui',
      pending: 'Menunggu Admin',
      rejected: 'Ditolak',
    };
    exportTransactionsToSpreadsheet(currentTransactions, {
      format,
      filenamePrefix: `PHBI-Kas_${activeStatusTab}${monthVal ? `_${monthVal}` : ''}`,
      periodLabel: monthVal || 'Semua Periode',
      statusLabel: statusMap[activeStatusTab] || activeStatusTab,
    });
  };
  document.getElementById('exportXlsxBtn').addEventListener('click', () => handleDashboardExport('xlsx'));
  document.getElementById('exportCsvBtn').addEventListener('click', () => handleDashboardExport('csv'));

  document.getElementById('editTxType').addEventListener('change', (e) => {
    populateCategorySelect(document.getElementById('editTxCategory'), e.target.value);
  });
  document.getElementById('closeEditModal').addEventListener('click', () => {
    document.getElementById('editModal').classList.remove('open');
  });
  document.getElementById('editTxForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('editTxId').value;
    try {
      const res = await apiFetch(`/api/transactions/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          type: document.getElementById('editTxType').value,
          category_id: Number(document.getElementById('editTxCategory').value),
          amount: Number(document.getElementById('editTxAmount').value),
          transaction_date: document.getElementById('editTxDate').value,
          description: document.getElementById('editTxDesc').value,
        }),
      });
      document.getElementById('editModal').classList.remove('open');
      showToast(res.message || 'Transaksi diperbarui.');
      await Promise.all([loadSummary(), loadTransactions()]);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  await refreshAll();
});
