let admMonthlyChart = null;
let admTopCatChart = null;
let currentAdminUser = null;
let activeApprovalTab = 'pending';
let activeTxStatusTab = '';
let allUsersCache = [];
let latestAdminTransactions = [];

/* ───────── Helpers ───────── */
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
    badge.textContent = 'Menunggu';
  }
  return badge;
}

function updatePendingBadge(count) {
  const navBadge = document.getElementById('pendingNavCount');
  const approvalCount = document.getElementById('approvalPendingCount');
  const admCount = document.getElementById('admPendingCount');

  if (navBadge) {
    navBadge.textContent = count;
    navBadge.style.display = count > 0 ? 'inline-block' : 'none';
  }
  if (approvalCount) approvalCount.textContent = count;
  if (admCount) admCount.textContent = count;
}

/* ───────── Section Navigation ───────── */
const SECTION_LABELS = {
  overview: 'Ringkasan',
  approvals: 'Persetujuan',
  users: 'Pengguna',
  categories: 'Kategori',
  transactions: 'Transaksi',
};

function closeMobileSidebarMenu() {
  const menu = document.getElementById('adminSidebarMenu');
  const btn = document.getElementById('adminMobileMenuBtn');
  if (menu) menu.classList.remove('open');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function switchSection(sectionKey) {
  ['overview', 'approvals', 'users', 'categories', 'transactions'].forEach((key) => {
    document.getElementById(`sec-${key}`).classList.toggle('hidden', key !== sectionKey);
  });
  document.querySelectorAll('.admin-nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.section === sectionKey);
  });
  const activeLabel = document.getElementById('adminMobileActiveLabel');
  if (activeLabel) {
    activeLabel.textContent = SECTION_LABELS[sectionKey] || 'Menu';
  }
  closeMobileSidebarMenu();
}

/* ───────── Overview ───────── */
async function loadOverview() {
  const data = await apiFetch('/api/admin/overview');

  document.getElementById('admTotalUsers').textContent =
    `${data.users.active} / ${data.users.total}`;
  document.getElementById('admTotalIncome').textContent =
    formatRupiah(data.transactions.total_income);
  document.getElementById('admTotalExpense').textContent =
    formatRupiah(data.transactions.total_expense);

  updatePendingBadge(data.transactions.pending_count || 0);

  // Monthly Chart
  const mCtx = document.getElementById('admMonthlyChart').getContext('2d');
  if (admMonthlyChart) admMonthlyChart.destroy();
  const ml = data.monthly || [];
  admMonthlyChart = new Chart(mCtx, {
    type: 'bar',
    data: {
      labels: ml.length ? ml.map((m) => m.month) : ['Belum ada data'],
      datasets: [
        {
          label: 'Pemasukan',
          data: ml.length ? ml.map((m) => m.income) : [0],
          backgroundColor: '#2563eb',
          borderRadius: 6,
        },
        {
          label: 'Pengeluaran',
          data: ml.length ? ml.map((m) => m.expense) : [0],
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
          ticks: { callback: (v) => `Rp ${Number(v).toLocaleString('id-ID')}` },
        },
      },
    },
  });

  // Top Category Chart
  const cCtx = document.getElementById('admTopCatChart').getContext('2d');
  if (admTopCatChart) admTopCatChart.destroy();
  const cats = data.top_categories || [];
  admTopCatChart = new Chart(cCtx, {
    type: 'doughnut',
    data: {
      labels: cats.length
        ? cats.map((c) => `${c.name} (${c.type === 'income' ? '+' : '-'})`)
        : ['Belum ada data'],
      datasets: [
        {
          data: cats.length ? cats.map((c) => c.total) : [1],
          backgroundColor: cats.length
            ? cats.map((c) => c.color || '#2563eb')
            : ['#dbeafe'],
          borderWidth: 1,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom' } },
    },
  });
}

/* ───────── Approvals ───────── */
async function loadApprovals() {
  const userId = document.getElementById('approvalUserFilter').value;
  const qs = new URLSearchParams({ status: activeApprovalTab });
  if (userId) qs.set('user_id', userId);

  const data = await apiFetch(`/api/admin/transactions?${qs.toString()}`);
  const tbody = document.getElementById('approvalTbody');
  tbody.innerHTML = '';

  if (data.transactions.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 7;
    td.className = 'text-muted';
    if (activeApprovalTab === 'pending') {
      td.innerHTML = '<span style="display:inline-flex;align-items:center;gap:6px;"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#0284c7" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg> Tidak ada transaksi yang menunggu persetujuan.</span>';
    } else {
      td.textContent =
        activeApprovalTab === 'approved'
          ? 'Belum ada transaksi yang disetujui.'
          : 'Belum ada transaksi yang ditolak.';
    }
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  data.transactions.forEach((tx) => {
    const tr = document.createElement('tr');

    const tdDate = document.createElement('td');
    tdDate.textContent = formatDate(tx.transaction_date);

    const tdUser = document.createElement('td');
    tdUser.style.fontWeight = '600';
    tdUser.textContent = tx.user_name;

    const tdCat = document.createElement('td');
    const dot = document.createElement('span');
    dot.style.cssText = `display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px;background:${tx.category_color || '#2563eb'}`;
    tdCat.appendChild(dot);
    tdCat.appendChild(document.createTextNode(tx.category_name));

    const tdDesc = document.createElement('td');
    tdDesc.textContent = tx.description || '-';

    const tdType = document.createElement('td');
    const tbadge = document.createElement('span');
    tbadge.className = `badge ${tx.type === 'income' ? 'badge-income' : 'badge-expense'}`;
    tbadge.textContent = tx.type === 'income' ? 'Pemasukan' : 'Pengeluaran';
    tdType.appendChild(tbadge);

    const tdAmt = document.createElement('td');
    tdAmt.style.cssText = `text-align:right;font-weight:800;color:${tx.type === 'income' ? '#0284c7' : '#e11d48'}`;
    tdAmt.textContent = formatRupiah(tx.amount);

    const tdAct = document.createElement('td');
    tdAct.style.cssText = 'text-align:center;white-space:nowrap;';

    async function changeStatus(status) {
      try {
        const res = await apiFetch(`/api/admin/transactions/${tx.id}/status`, {
          method: 'PUT',
          body: JSON.stringify({ status }),
        });
        showToast(res.message || 'Status diperbarui.', 'success');
        await Promise.all([loadOverview(), loadApprovals()]);
      } catch (err) {
        showToast(err.message, 'error');
      }
    }

    if (activeApprovalTab === 'pending') {
      const approveBtn = document.createElement('button');
      approveBtn.type = 'button';
      approveBtn.className = 'btn btn-approve btn-sm btn-pill';
      approveBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg> Setujui';
      approveBtn.style.marginRight = '0.35rem';
      approveBtn.addEventListener('click', () => changeStatus('approved'));

      const rejectBtn = document.createElement('button');
      rejectBtn.type = 'button';
      rejectBtn.className = 'btn btn-reject btn-sm btn-pill';
      rejectBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg> Tolak';
      rejectBtn.addEventListener('click', () => changeStatus('rejected'));

      tdAct.append(approveBtn, rejectBtn);
    } else if (activeApprovalTab === 'approved') {
      const rejectBtn = document.createElement('button');
      rejectBtn.type = 'button';
      rejectBtn.className = 'btn btn-reject btn-sm btn-pill';
      rejectBtn.textContent = 'Tolak';
      rejectBtn.style.marginRight = '0.35rem';
      rejectBtn.addEventListener('click', () => changeStatus('rejected'));

      const pendingBtn = document.createElement('button');
      pendingBtn.type = 'button';
      pendingBtn.className = 'btn btn-outline btn-sm btn-pill';
      pendingBtn.textContent = 'Pending';
      pendingBtn.addEventListener('click', () => changeStatus('pending'));

      tdAct.append(rejectBtn, pendingBtn);
    } else {
      const approveBtn = document.createElement('button');
      approveBtn.type = 'button';
      approveBtn.className = 'btn btn-approve btn-sm btn-pill';
      approveBtn.textContent = 'Setujui';
      approveBtn.style.marginRight = '0.35rem';
      approveBtn.addEventListener('click', () => changeStatus('approved'));

      const pendingBtn = document.createElement('button');
      pendingBtn.type = 'button';
      pendingBtn.className = 'btn btn-outline btn-sm btn-pill';
      pendingBtn.textContent = 'Pending';
      pendingBtn.addEventListener('click', () => changeStatus('pending'));

      tdAct.append(approveBtn, pendingBtn);
    }

    tr.append(tdDate, tdUser, tdCat, tdDesc, tdType, tdAmt, tdAct);
    tbody.appendChild(tr);
  });
}

/* ───────── Users ───────── */
async function loadAdminUsers() {
  const data = await apiFetch('/api/admin/users');
  allUsersCache = data.users || [];

  // Populate user filter in approvals
  const sel = document.getElementById('approvalUserFilter');
  const curVal = sel.value;
  sel.innerHTML = '<option value="">Semua Pengguna</option>';
  allUsersCache.forEach((u) => {
    const opt = document.createElement('option');
    opt.value = u.id;
    opt.textContent = `${u.name} (${u.email})`;
    if (String(u.id) === curVal) opt.selected = true;
    sel.appendChild(opt);
  });

  const tbody = document.getElementById('admUsersBody');
  tbody.innerHTML = '';

  allUsersCache.forEach((u) => {
    const tr = document.createElement('tr');

    const tdName = document.createElement('td');
    tdName.style.fontWeight = '700';
    tdName.textContent = u.name;

    const tdEmail = document.createElement('td');
    tdEmail.textContent = u.email;
    tdEmail.style.color = '#64748b';
    tdEmail.style.fontSize = '0.85rem';

    const tdRole = document.createElement('td');
    const roleBadge = document.createElement('span');
    roleBadge.className = `badge ${u.role === 'admin' ? 'badge-admin' : 'badge-user'}`;
    roleBadge.textContent = u.role;
    tdRole.appendChild(roleBadge);

    const tdStatus = document.createElement('td');
    const sBadge = document.createElement('span');
    sBadge.className = `badge ${u.is_active ? 'badge-approved' : 'badge-rejected'}`;
    sBadge.textContent = u.is_active ? 'Aktif' : 'Nonaktif';
    tdStatus.appendChild(sBadge);

    const tdCount = document.createElement('td');
    tdCount.style.textAlign = 'right';
    tdCount.textContent = u.transaction_count;

    const tdBal = document.createElement('td');
    tdBal.style.cssText = 'text-align:right;font-weight:700;color:#1d4ed8';
    tdBal.textContent = formatRupiah(u.balance);

    const tdAct = document.createElement('td');
    tdAct.style.cssText = 'text-align:right;white-space:nowrap;';

    if (u.id !== currentAdminUser.id) {
      const toggleRoleBtn = document.createElement('button');
      toggleRoleBtn.type = 'button';
      toggleRoleBtn.className = 'btn btn-outline btn-sm btn-pill';
      toggleRoleBtn.textContent = u.role === 'admin' ? 'Jadikan User' : 'Jadikan Admin';
      toggleRoleBtn.style.marginRight = '0.35rem';
      toggleRoleBtn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/admin/users/${u.id}`, {
            method: 'PUT',
            body: JSON.stringify({ role: u.role === 'admin' ? 'user' : 'admin' }),
          });
          showToast('Role pengguna diperbarui.', 'success');
          loadAdminUsers();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });

      const toggleActiveBtn = document.createElement('button');
      toggleActiveBtn.type = 'button';
      toggleActiveBtn.className = 'btn btn-outline btn-sm btn-pill';
      toggleActiveBtn.textContent = u.is_active ? 'Nonaktifkan' : 'Aktifkan';
      toggleActiveBtn.style.marginRight = '0.35rem';
      toggleActiveBtn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/admin/users/${u.id}`, {
            method: 'PUT',
            body: JSON.stringify({ is_active: !u.is_active }),
          });
          showToast('Status pengguna diperbarui.', 'success');
          loadAdminUsers();
          loadOverview();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger btn-sm btn-pill';
      delBtn.textContent = 'Hapus';
      delBtn.addEventListener('click', async () => {
        if (!confirm(`Hapus pengguna "${u.name}" beserta semua transaksinya? Ini tidak dapat dibatalkan.`)) return;
        try {
          await apiFetch(`/api/admin/users/${u.id}`, { method: 'DELETE' });
          showToast('Pengguna berhasil dihapus.', 'success');
          loadAdminUsers();
          loadOverview();
          loadAdminAllTransactions();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });

      tdAct.append(toggleRoleBtn, toggleActiveBtn, delBtn);
    } else {
      const selfNote = document.createElement('span');
      selfNote.className = 'text-muted';
      selfNote.textContent = '(Akun Anda)';
      tdAct.appendChild(selfNote);
    }

    tr.append(tdName, tdEmail, tdRole, tdStatus, tdCount, tdBal, tdAct);
    tbody.appendChild(tr);
  });
}

/* ───────── Categories ───────── */
async function loadAdminCategories() {
  const data = await apiFetch('/api/admin/categories');
  const tbody = document.getElementById('admCatsBody');
  tbody.innerHTML = '';

  data.categories.forEach((cat) => {
    const tr = document.createElement('tr');

    const tdName = document.createElement('td');
    const dot = document.createElement('span');
    dot.style.cssText = `display:inline-block;width:11px;height:11px;border-radius:50%;margin-right:7px;background:${cat.color}`;
    tdName.appendChild(dot);
    tdName.appendChild(document.createTextNode(cat.name));

    const tdType = document.createElement('td');
    const tb = document.createElement('span');
    tb.className = `badge ${cat.type === 'income' ? 'badge-income' : 'badge-expense'}`;
    tb.textContent = cat.type === 'income' ? 'Pemasukan' : 'Pengeluaran';
    tdType.appendChild(tb);

    const tdScope = document.createElement('td');
    tdScope.textContent = cat.user_id ? `Kustom — ${cat.owner_name || 'User'}` : 'Global (Default)';
    tdScope.style.color = '#64748b';
    tdScope.style.fontSize = '0.85rem';

    const tdUsage = document.createElement('td');
    tdUsage.style.textAlign = 'right';
    tdUsage.textContent = `${cat.usage_count} transaksi`;

    const tdAct = document.createElement('td');
    tdAct.style.textAlign = 'right';
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger btn-sm btn-pill';
    delBtn.textContent = 'Hapus';
    delBtn.addEventListener('click', async () => {
      try {
        await apiFetch(`/api/admin/categories/${cat.id}`, { method: 'DELETE' });
        showToast('Kategori dihapus.', 'success');
        loadAdminCategories();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
    tdAct.appendChild(delBtn);

    tr.append(tdName, tdType, tdScope, tdUsage, tdAct);
    tbody.appendChild(tr);
  });
}

/* ───────── All Transactions Monitor ───────── */
async function loadAdminAllTransactions() {
  const type = document.getElementById('admTxTypeFilter').value;
  const qs = new URLSearchParams();
  if (type) qs.set('type', type);
  if (activeTxStatusTab) qs.set('status', activeTxStatusTab);

  const data = await apiFetch(`/api/admin/transactions?${qs.toString()}`);
  latestAdminTransactions = data.transactions || [];
  const tbody = document.getElementById('admTxBody');
  tbody.innerHTML = '';

  if (data.transactions.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 8;
    td.className = 'text-muted';
    td.textContent = 'Belum ada transaksi yang sesuai filter.';
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  data.transactions.forEach((tx) => {
    const tr = document.createElement('tr');

    const tdDate = document.createElement('td');
    tdDate.textContent = formatDate(tx.transaction_date);

    const tdUser = document.createElement('td');
    tdUser.style.fontWeight = '600';
    tdUser.textContent = tx.user_name;

    const tdCat = document.createElement('td');
    tdCat.textContent = tx.category_name;

    const tdDesc = document.createElement('td');
    tdDesc.textContent = tx.description || '-';

    const tdType = document.createElement('td');
    const tb = document.createElement('span');
    tb.className = `badge ${tx.type === 'income' ? 'badge-income' : 'badge-expense'}`;
    tb.textContent = tx.type === 'income' ? 'Pemasukan' : 'Pengeluaran';
    tdType.appendChild(tb);

    const tdSt = document.createElement('td');
    tdSt.appendChild(statusBadge(tx.status));

    const tdAmt = document.createElement('td');
    tdAmt.style.cssText = `text-align:right;font-weight:700;color:${tx.type === 'income' ? '#0284c7' : '#e11d48'}`;
    tdAmt.textContent = formatRupiah(tx.amount);

    const tdAct = document.createElement('td');
    tdAct.style.cssText = 'text-align:center;white-space:nowrap;';

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger btn-sm btn-pill';
    delBtn.textContent = 'Hapus';
    delBtn.addEventListener('click', async () => {
      if (!confirm('Hapus transaksi ini permanen?')) return;
      try {
        await apiFetch(`/api/admin/transactions/${tx.id}`, { method: 'DELETE' });
        showToast('Transaksi dihapus.', 'success');
        loadAdminAllTransactions();
        loadOverview();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
    tdAct.appendChild(delBtn);

    tr.append(tdDate, tdUser, tdCat, tdDesc, tdType, tdSt, tdAmt, tdAct);
    tbody.appendChild(tr);
  });
}

/* ───────── DOMContentLoaded ───────── */
document.addEventListener('DOMContentLoaded', async () => {
  currentAdminUser = await requireAuth('admin');
  if (!currentAdminUser) return;

  // Set sidebar info
  document.getElementById('sidebarName').textContent = currentAdminUser.name;
  document.getElementById('sidebarAvatar').textContent =
    currentAdminUser.name.charAt(0).toUpperCase();

  document.getElementById('adminLogoutBtn').addEventListener('click', logout);

  // Mobile dropdown toggle
  const mobileMenuBtn = document.getElementById('adminMobileMenuBtn');
  const sidebarMenu = document.getElementById('adminSidebarMenu');
  const adminSidebar = document.getElementById('adminSidebar');
  if (mobileMenuBtn && sidebarMenu) {
    mobileMenuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = sidebarMenu.classList.toggle('open');
      mobileMenuBtn.setAttribute('aria-expanded', String(isOpen));
    });
    document.addEventListener('click', (e) => {
      if (adminSidebar && !adminSidebar.contains(e.target)) {
        closeMobileSidebarMenu();
      }
    });
  }

  // Section nav
  document.querySelectorAll('.admin-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchSection(btn.dataset.section);
      if (btn.dataset.section === 'approvals') loadApprovals();
      if (btn.dataset.section === 'users') loadAdminUsers();
      if (btn.dataset.section === 'categories') loadAdminCategories();
      if (btn.dataset.section === 'transactions') loadAdminAllTransactions();
    });
  });

  // Approval tabs
  document.querySelectorAll('[data-appr]').forEach((tab) => {
    tab.addEventListener('click', () => {
      activeApprovalTab = tab.dataset.appr;
      document.querySelectorAll('[data-appr]').forEach((t) =>
        t.classList.toggle('active', t === tab)
      );
      loadApprovals();
    });
  });

  document.getElementById('approvalUserFilter').addEventListener('change', loadApprovals);

  // Tx status tabs (monitor section)
  document.querySelectorAll('[data-txstatus]').forEach((tab) => {
    tab.addEventListener('click', () => {
      activeTxStatusTab = tab.dataset.txstatus;
      document.querySelectorAll('[data-txstatus]').forEach((t) =>
        t.classList.toggle('active', t === tab)
      );
      loadAdminAllTransactions();
    });
  });

  document.getElementById('admTxTypeFilter').addEventListener('change', loadAdminAllTransactions);

  const handleAdminExport = (format) => {
    const statusMap = {
      '': 'Semua Status',
      pending: 'Pending',
      approved: 'Disetujui',
      rejected: 'Ditolak',
    };
    const statusKey = activeTxStatusTab || 'semua';
    exportTransactionsToSpreadsheet(latestAdminTransactions, {
      format,
      filenamePrefix: `PHBI-Kas-Admin_${statusKey}`,
      periodLabel: 'Semua Periode',
      statusLabel: statusMap[activeTxStatusTab] || 'Semua Status',
    });
  };
  document.getElementById('admExportXlsxBtn').addEventListener('click', () => handleAdminExport('xlsx'));
  document.getElementById('admExportCsvBtn').addEventListener('click', () => handleAdminExport('csv'));

  // Create user form
  document.getElementById('admCreateUserForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('admNewName').value,
          email: document.getElementById('admNewEmail').value,
          password: document.getElementById('admNewPass').value,
          role: document.getElementById('admNewRole').value,
        }),
      });
      e.target.reset();
      showToast('Pengguna berhasil ditambahkan.', 'success');
      loadAdminUsers();
      loadOverview();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Create category form
  document.getElementById('admCreateCatForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/categories', {
        method: 'POST',
        body: JSON.stringify({
          type: document.getElementById('admCatType').value,
          name: document.getElementById('admCatName').value,
          color: document.getElementById('admCatColor').value,
        }),
      });
      document.getElementById('admCatName').value = '';
      showToast('Kategori global ditambahkan.', 'success');
      loadAdminCategories();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Load all data
  await Promise.all([loadOverview(), loadAdminUsers()]);
});
