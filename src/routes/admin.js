const express = require('express');
const bcrypt = require('bcryptjs');
const { pool } = require('../config/db');
const { authenticate, requireAdmin } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate, requireAdmin);

router.get('/overview', async (req, res) => {
  try {
    const [[userStats]] = await pool.query(`
      SELECT
        COUNT(*) AS total_users,
        SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active_users,
        SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END) AS total_admins
      FROM users
    `);

    const [[txStats]] = await pool.query(`
      SELECT
        COUNT(*) AS total_transactions,
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
        COALESCE(SUM(CASE WHEN type = 'income' AND status = 'approved' THEN amount ELSE 0 END), 0) AS total_income,
        COALESCE(SUM(CASE WHEN type = 'expense' AND status = 'approved' THEN amount ELSE 0 END), 0) AS total_expense
      FROM transactions
    `);

    const [monthlyRows] = await pool.query(`
      SELECT
        DATE_FORMAT(transaction_date, '%Y-%m') AS month,
        COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income,
        COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS expense
      FROM transactions
      WHERE status = 'approved'
        AND transaction_date >= DATE_SUB(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL 5 MONTH)
      GROUP BY DATE_FORMAT(transaction_date, '%Y-%m')
      ORDER BY month ASC
    `);

    const [topCategories] = await pool.query(`
      SELECT c.name, c.type, c.color, COALESCE(SUM(t.amount), 0) AS total
      FROM transactions t
      JOIN categories c ON c.id = t.category_id
      WHERE t.status = 'approved'
      GROUP BY c.id, c.name, c.type, c.color
      ORDER BY total DESC
      LIMIT 8
    `);

    const totalIncome = Number(txStats.total_income || 0);
    const totalExpense = Number(txStats.total_expense || 0);

    res.json({
      users: {
        total: Number(userStats.total_users || 0),
        active: Number(userStats.active_users || 0),
        admins: Number(userStats.total_admins || 0),
      },
      transactions: {
        total_count: Number(txStats.total_transactions || 0),
        pending_count: Number(txStats.pending_count || 0),
        total_income: totalIncome,
        total_expense: totalExpense,
        net_balance: totalIncome - totalExpense,
      },
      monthly: monthlyRows.map((r) => ({
        month: r.month,
        income: Number(r.income),
        expense: Number(r.expense),
      })),
      top_categories: topCategories.map((c) => ({
        ...c,
        total: Number(c.total),
      })),
    });
  } catch (err) {
    console.error('Admin overview error:', err);
    res.status(500).json({ error: 'Gagal memuat ringkasan admin.' });
  }
});

router.get('/users', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT
        u.id,
        u.name,
        u.email,
        u.role,
        u.is_active,
        u.created_at,
        COUNT(t.id) AS transaction_count,
        COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END), 0) AS total_income,
        COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount ELSE 0 END), 0) AS total_expense
      FROM users u
      LEFT JOIN transactions t ON t.user_id = u.id
      GROUP BY u.id, u.name, u.email, u.role, u.is_active, u.created_at
      ORDER BY u.id ASC
    `);

    res.json({
      users: rows.map((u) => ({
        ...u,
        is_active: Boolean(u.is_active),
        total_income: Number(u.total_income),
        total_expense: Number(u.total_expense),
        balance: Number(u.total_income) - Number(u.total_expense),
      })),
    });
  } catch (err) {
    console.error('Admin users error:', err);
    res.status(500).json({ error: 'Gagal memuat daftar pengguna.' });
  }
});

router.post('/users', async (req, res) => {
  try {
    const { name, email, password, role } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Nama, email, dan password wajib diisi.' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password minimal 6 karakter.' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const userRole = role === 'admin' ? 'admin' : 'user';

    const [existing] = await pool.query('SELECT id FROM users WHERE email = ? LIMIT 1', [normalizedEmail]);
    if (existing.length > 0) {
      return res.status(409).json({ error: 'Email sudah digunakan.' });
    }

    const hash = await bcrypt.hash(String(password), 10);
    const [result] = await pool.query(
      'INSERT INTO users (name, email, password_hash, role, is_active) VALUES (?, ?, ?, ?, 1)',
      [String(name).trim(), normalizedEmail, hash, userRole]
    );

    res.status(201).json({
      user: {
        id: result.insertId,
        name: String(name).trim(),
        email: normalizedEmail,
        role: userRole,
        is_active: true,
      },
    });
  } catch (err) {
    console.error('Admin create user error:', err);
    res.status(500).json({ error: 'Gagal menambahkan pengguna.' });
  }
});

router.put('/users/:id', async (req, res) => {
  try {
    const targetId = Number(req.params.id);
    const { name, role, is_active, password } = req.body;

    const [rows] = await pool.query('SELECT id, role FROM users WHERE id = ? LIMIT 1', [targetId]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    }

    if (targetId === req.user.id && is_active === false) {
      return res.status(400).json({ error: 'Tidak dapat menonaktifkan akun Anda sendiri.' });
    }
    if (targetId === req.user.id && role && role !== 'admin') {
      return res.status(400).json({ error: 'Tidak dapat menurunkan role akun Anda sendiri.' });
    }

    const updates = [];
    const params = [];

    if (name !== undefined && String(name).trim()) {
      updates.push('name = ?');
      params.push(String(name).trim());
    }
    if (role === 'admin' || role === 'user') {
      updates.push('role = ?');
      params.push(role);
    }
    if (typeof is_active === 'boolean') {
      updates.push('is_active = ?');
      params.push(is_active ? 1 : 0);
    }
    if (password && String(password).length >= 6) {
      const hash = await bcrypt.hash(String(password), 10);
      updates.push('password_hash = ?');
      params.push(hash);
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'Tidak ada data yang diperbarui.' });
    }

    params.push(targetId);
    await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);

    res.json({ message: 'Data pengguna berhasil diperbarui.' });
  } catch (err) {
    console.error('Admin update user error:', err);
    res.status(500).json({ error: 'Gagal memperbarui pengguna.' });
  }
});

router.delete('/users/:id', async (req, res) => {
  try {
    const targetId = Number(req.params.id);
    if (targetId === req.user.id) {
      return res.status(400).json({ error: 'Tidak dapat menghapus akun Anda sendiri.' });
    }

    const [result] = await pool.query('DELETE FROM users WHERE id = ?', [targetId]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    }

    res.json({ message: 'Pengguna dan seluruh transaksinya berhasil dihapus.' });
  } catch (err) {
    console.error('Admin delete user error:', err);
    res.status(500).json({ error: 'Gagal menghapus pengguna.' });
  }
});

router.get('/categories', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT
        c.id,
        c.user_id,
        u.name AS owner_name,
        c.name,
        c.type,
        c.color,
        COUNT(t.id) AS usage_count
      FROM categories c
      LEFT JOIN users u ON u.id = c.user_id
      LEFT JOIN transactions t ON t.category_id = c.id
      GROUP BY c.id, c.user_id, u.name, c.name, c.type, c.color
      ORDER BY (c.user_id IS NOT NULL) ASC, c.type ASC, c.name ASC
    `);

    res.json({ categories: rows });
  } catch (err) {
    console.error('Admin get categories error:', err);
    res.status(500).json({ error: 'Gagal memuat kategori.' });
  }
});

router.post('/categories', async (req, res) => {
  try {
    const { name, type, color } = req.body;
    if (!name || !['income', 'expense'].includes(type)) {
      return res.status(400).json({ error: 'Nama dan tipe kategori wajib diisi.' });
    }

    const cleanName = String(name).trim();
    const chosenColor = color || (type === 'income' ? '#10b981' : '#f43f5e');

    const [existing] = await pool.query(
      'SELECT id FROM categories WHERE user_id IS NULL AND LOWER(name) = LOWER(?) AND type = ? LIMIT 1',
      [cleanName, type]
    );
    if (existing.length > 0) {
      return res.status(409).json({ error: 'Kategori global dengan nama dan tipe tersebut sudah ada.' });
    }

    const [result] = await pool.query(
      'INSERT INTO categories (user_id, name, type, color) VALUES (NULL, ?, ?, ?)',
      [cleanName, type, chosenColor]
    );

    res.status(201).json({
      category: { id: result.insertId, user_id: null, name: cleanName, type, color: chosenColor },
    });
  } catch (err) {
    console.error('Admin create category error:', err);
    res.status(500).json({ error: 'Gagal menambahkan kategori global.' });
  }
});

router.delete('/categories/:id', async (req, res) => {
  try {
    const catId = Number(req.params.id);
    const [txRows] = await pool.query('SELECT COUNT(*) AS cnt FROM transactions WHERE category_id = ?', [catId]);
    if (txRows[0].cnt > 0) {
      return res.status(409).json({
        error: 'Kategori ini sedang digunakan pada transaksi sehingga tidak dapat dihapus.',
      });
    }

    const [result] = await pool.query('DELETE FROM categories WHERE id = ?', [catId]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Kategori tidak ditemukan.' });
    }

    res.json({ message: 'Kategori berhasil dihapus.' });
  } catch (err) {
    console.error('Admin delete category error:', err);
    res.status(500).json({ error: 'Gagal menghapus kategori.' });
  }
});

router.get('/transactions', async (req, res) => {
  try {
    const { user_id, type, status } = req.query;
    const conditions = ['1 = 1'];
    const params = [];

    if (user_id) {
      conditions.push('t.user_id = ?');
      params.push(Number(user_id));
    }
    if (type === 'income' || type === 'expense') {
      conditions.push('t.type = ?');
      params.push(type);
    }
    if (status === 'pending' || status === 'approved' || status === 'rejected') {
      conditions.push('t.status = ?');
      params.push(status);
    }

    const [rows] = await pool.query(
      `SELECT
         t.id,
         t.user_id,
         u.name AS user_name,
         u.email AS user_email,
         t.type,
         t.amount,
         t.description,
         t.transaction_date,
         t.status,
         c.name AS category_name,
         c.color AS category_color
       FROM transactions t
       JOIN users u ON u.id = t.user_id
       JOIN categories c ON c.id = t.category_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY (t.status = 'pending') DESC, t.transaction_date DESC, t.id DESC
       LIMIT 300`,
      params
    );

    res.json({
      transactions: rows.map((r) => ({ ...r, amount: Number(r.amount) })),
    });
  } catch (err) {
    console.error('Admin transactions error:', err);
    res.status(500).json({ error: 'Gagal memuat transaksi.' });
  }
});

router.put('/transactions/:id/status', async (req, res) => {
  try {
    const txId = Number(req.params.id);
    const { status } = req.body;
    if (!['approved', 'rejected', 'pending'].includes(status)) {
      return res.status(400).json({ error: 'Status tidak valid.' });
    }

    const [result] = await pool.query('UPDATE transactions SET status = ? WHERE id = ?', [status, txId]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
    }

    res.json({
      message:
        status === 'approved'
          ? 'Transaksi disetujui dan sekarang tampil di halaman utama.'
          : status === 'rejected'
            ? 'Transaksi ditolak.'
            : 'Status transaksi dikembalikan ke pending.',
    });
  } catch (err) {
    console.error('Admin update status error:', err);
    res.status(500).json({ error: 'Gagal memperbarui status transaksi.' });
  }
});

router.delete('/transactions/:id', async (req, res) => {
  try {
    const txId = Number(req.params.id);
    const [result] = await pool.query('DELETE FROM transactions WHERE id = ?', [txId]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
    }
    res.json({ message: 'Transaksi berhasil dihapus.' });
  } catch (err) {
    console.error('Admin delete transaction error:', err);
    res.status(500).json({ error: 'Gagal menghapus transaksi.' });
  }
});

module.exports = router;
