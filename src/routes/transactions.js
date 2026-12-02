const express = require('express');
const { pool } = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { findOrCreateUserCategory } = require('./categories');

const router = express.Router();
router.use(authenticate);

async function resolveCategoryId(userId, type, categoryId, customCategoryName) {
  if (customCategoryName && String(customCategoryName).trim()) {
    const cat = await findOrCreateUserCategory(userId, customCategoryName, type);
    return cat.id;
  }

  const parsedId = Number(categoryId);
  if (!parsedId) {
    throw new Error('Silakan pilih kategori atau ketik nama kategori baru.');
  }

  const [rows] = await pool.query(
    'SELECT id, type FROM categories WHERE id = ? AND (user_id IS NULL OR user_id = ?) LIMIT 1',
    [parsedId, userId]
  );

  if (rows.length === 0) {
    throw new Error('Kategori tidak valid.');
  }
  if (rows[0].type !== type) {
    throw new Error('Tipe kategori tidak sesuai dengan tipe transaksi.');
  }

  return rows[0].id;
}

router.get('/summary', async (req, res) => {
  try {
    const userId = req.user.id;
    const { month } = req.query;

    const monthParams = [];
    let monthFilter = '';
    if (month && /^\d{4}-\d{2}$/.test(month)) {
      monthFilter = "AND DATE_FORMAT(t.transaction_date, '%Y-%m') = ?";
      monthParams.push(month);
    }

    const [totalsRows] = await pool.query(
      `SELECT
         COALESCE(SUM(CASE WHEN t.type = 'income' AND t.status = 'approved' THEN t.amount ELSE 0 END), 0) AS total_income,
         COALESCE(SUM(CASE WHEN t.type = 'expense' AND t.status = 'approved' THEN t.amount ELSE 0 END), 0) AS total_expense,
         SUM(CASE WHEN t.status = 'approved' THEN 1 ELSE 0 END) AS total_count,
         SUM(CASE WHEN t.status = 'pending' AND t.user_id = ? THEN 1 ELSE 0 END) AS pending_count
       FROM transactions t
       WHERE 1 = 1 ${monthFilter}`,
      [userId, ...monthParams]
    );

    const totalIncome = Number(totalsRows[0].total_income || 0);
    const totalExpense = Number(totalsRows[0].total_expense || 0);

    // Monthly trend (last 6 months, approved across entire community)
    const [monthlyRows] = await pool.query(
      `SELECT
         DATE_FORMAT(transaction_date, '%Y-%m') AS month,
         COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income,
         COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS expense
       FROM transactions
       WHERE status = 'approved'
         AND transaction_date >= DATE_SUB(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL 5 MONTH)
       GROUP BY DATE_FORMAT(transaction_date, '%Y-%m')
       ORDER BY month ASC`
    );

    // Category breakdown (approved across entire community)
    const [categoryRows] = await pool.query(
      `SELECT
         c.id,
         c.name,
         c.type,
         c.color,
         COALESCE(SUM(t.amount), 0) AS total
       FROM transactions t
       JOIN categories c ON c.id = t.category_id
       WHERE t.status = 'approved' ${monthFilter}
       GROUP BY c.id, c.name, c.type, c.color
       ORDER BY total DESC`,
      monthParams
    );

    res.json({
      totals: {
        total_income: totalIncome,
        total_expense: totalExpense,
        balance: totalIncome - totalExpense,
        total_count: Number(totalsRows[0].total_count || 0),
        pending_count: Number(totalsRows[0].pending_count || 0),
      },
      monthly: monthlyRows.map((r) => ({
        month: r.month,
        income: Number(r.income),
        expense: Number(r.expense),
      })),
      by_category: categoryRows.map((r) => ({
        id: r.id,
        name: r.name,
        type: r.type,
        color: r.color,
        total: Number(r.total),
      })),
    });
  } catch (err) {
    console.error('Summary error:', err);
    res.status(500).json({ error: 'Gagal memuat ringkasan keuangan.' });
  }
});

router.get('/', async (req, res) => {
  try {
    const { type, category_id, month, search, status } = req.query;
    const conditions = [];
    const params = [];

    if (status === 'pending' || status === 'rejected') {
      conditions.push('t.user_id = ?');
      params.push(req.user.id);
      conditions.push('t.status = ?');
      params.push(status);
    } else if (status === 'all') {
      conditions.push('(t.status = ? OR t.user_id = ?)');
      params.push('approved', req.user.id);
    } else {
      // Approved community transactions are visible to all members
      conditions.push("t.status = 'approved'");
    }

    if (type === 'income' || type === 'expense') {
      conditions.push('t.type = ?');
      params.push(type);
    }
    if (category_id) {
      conditions.push('t.category_id = ?');
      params.push(Number(category_id));
    }
    if (month && /^\d{4}-\d{2}$/.test(month)) {
      conditions.push("DATE_FORMAT(t.transaction_date, '%Y-%m') = ?");
      params.push(month);
    }
    if (search && String(search).trim()) {
      conditions.push('(t.description LIKE ? OR c.name LIKE ? OR u.name LIKE ?)');
      const term = `%${String(search).trim()}%`;
      params.push(term, term, term);
    }

    const [rows] = await pool.query(
      `SELECT
         t.id,
         t.user_id,
         u.name AS user_name,
         t.type,
         t.amount,
         t.description,
         t.transaction_date,
         t.status,
         t.category_id,
         c.name AS category_name,
         c.color AS category_color,
         t.created_at
       FROM transactions t
       JOIN users u ON u.id = t.user_id
       JOIN categories c ON c.id = t.category_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY t.transaction_date DESC, t.id DESC
       LIMIT 200`,
      params
    );

    res.json({
      transactions: rows.map((r) => ({
        ...r,
        amount: Number(r.amount),
      })),
    });
  } catch (err) {
    console.error('Get transactions error:', err);
    res.status(500).json({ error: 'Gagal memuat daftar transaksi.' });
  }
});

router.post('/', async (req, res) => {
  try {
    const { type, amount, category_id, custom_category_name, description, transaction_date } = req.body;

    if (!['income', 'expense'].includes(type)) {
      return res.status(400).json({ error: 'Tipe transaksi harus income atau expense.' });
    }
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ error: 'Nominal harus lebih dari 0.' });
    }
    if (!transaction_date || !/^\d{4}-\d{2}-\d{2}$/.test(transaction_date)) {
      return res.status(400).json({ error: 'Tanggal transaksi tidak valid (YYYY-MM-DD).' });
    }

    const resolvedCatId = await resolveCategoryId(req.user.id, type, category_id, custom_category_name);

    const [result] = await pool.query(
      `INSERT INTO transactions (user_id, category_id, type, amount, description, transaction_date, status)
       VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
      [req.user.id, resolvedCatId, type, numericAmount, String(description || '').trim(), transaction_date]
    );

    const [created] = await pool.query(
      `SELECT t.id, t.type, t.amount, t.description, t.transaction_date, t.status, t.category_id,
              c.name AS category_name, c.color AS category_color
       FROM transactions t
       JOIN categories c ON c.id = t.category_id
       WHERE t.id = ? LIMIT 1`,
      [result.insertId]
    );

    res.status(201).json({
      message: 'Transaksi dikirim dan menunggu persetujuan admin.',
      transaction: { ...created[0], amount: Number(created[0].amount) },
    });
  } catch (err) {
    console.error('Create transaction error:', err);
    res.status(400).json({ error: err.message || 'Gagal menyimpan transaksi.' });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const txId = Number(req.params.id);
    const [existing] = await pool.query(
      'SELECT id FROM transactions WHERE id = ? AND user_id = ? LIMIT 1',
      [txId, req.user.id]
    );
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
    }

    const { type, amount, category_id, custom_category_name, description, transaction_date } = req.body;
    if (!['income', 'expense'].includes(type)) {
      return res.status(400).json({ error: 'Tipe transaksi harus income atau expense.' });
    }
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ error: 'Nominal harus lebih dari 0.' });
    }
    if (!transaction_date || !/^\d{4}-\d{2}-\d{2}$/.test(transaction_date)) {
      return res.status(400).json({ error: 'Tanggal transaksi tidak valid.' });
    }

    const resolvedCatId = await resolveCategoryId(req.user.id, type, category_id, custom_category_name);

    await pool.query(
      `UPDATE transactions
       SET type = ?, category_id = ?, amount = ?, description = ?, transaction_date = ?, status = 'pending'
       WHERE id = ? AND user_id = ?`,
      [type, resolvedCatId, numericAmount, String(description || '').trim(), transaction_date, txId, req.user.id]
    );

    res.json({ message: 'Transaksi diperbarui dan menunggu persetujuan ulang admin.' });
  } catch (err) {
    console.error('Update transaction error:', err);
    res.status(400).json({ error: err.message || 'Gagal memperbarui transaksi.' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const txId = Number(req.params.id);
    const [result] = await pool.query(
      'DELETE FROM transactions WHERE id = ? AND user_id = ?',
      [txId, req.user.id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
    }

    res.json({ message: 'Transaksi berhasil dihapus.' });
  } catch (err) {
    console.error('Delete transaction error:', err);
    res.status(500).json({ error: 'Gagal menghapus transaksi.' });
  }
});

module.exports = router;
