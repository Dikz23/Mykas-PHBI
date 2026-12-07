const TOKEN_KEY = 'mykas_token';
const USER_KEY = 'mykas_user';

function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

function logout() {
  const isAdminArea = window.location.pathname.startsWith('/admin');
  clearSession();
  window.location.href = isAdminArea ? '/admin/login' : '/login';
}

async function apiFetch(url, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));

  if (res.status === 401) {
    clearSession();
    const p = window.location.pathname;
    if (p !== '/login' && p !== '/admin/login' && p !== '/welcome' && p !== '/landing') {
      window.location.href = p.startsWith('/admin') ? '/admin/login' : '/welcome';
    }
    throw new Error(data.error || 'Sesi berakhir. Silakan login kembali.');
  }

  if (!res.ok) {
    throw new Error(data.error || 'Terjadi kesalahan pada server.');
  }

  return data;
}

async function requireAuth(requiredRole = null) {
  const isAdminRequired = requiredRole === 'admin';
  const loginTarget = isAdminRequired ? '/admin/login' : '/welcome';
  const token = getToken();
  if (!token) {
    window.location.href = loginTarget;
    return null;
  }

  try {
    const { user } = await apiFetch('/api/auth/me');
    localStorage.setItem(USER_KEY, JSON.stringify(user));

    if (requiredRole && user.role !== requiredRole) {
      window.location.href = isAdminRequired ? '/admin/login' : '/';
      return null;
    }
    return user;
  } catch {
    clearSession();
    window.location.href = loginTarget;
    return null;
  }
}

function formatRupiah(amount) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number(amount || 0));
}

function formatDate(dateStr) {
  if (!dateStr) return '-';
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00`);
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function showToast(message, type = 'success') {
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}
