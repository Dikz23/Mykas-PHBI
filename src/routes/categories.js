const express = require('express');
const { pool } = require('../config/db');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

const PALETTE = [
  '#10b981', '#3b82f6', '#6366f1', '#a855f7',
  '#ec4899', '#f43f5e', '#fb923c', '#eab308',
  '#14b8a6', '#06b6d4',
];

function pickColor(name) {
  let sum = 0;
  for (let i = 0; i < name.length; i += 1) {
    sum += name.charCodeAt(i);
  }
  return PALETTE[sum % PALETTE.length];
}

async function findOrCreateUserCategory(userId, name, type, color) {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    throw new Error('Nama kategori tidak boleh kosong.');
  }
  if (!['income', 'expense'].includes(type)) {
    throw new Error('Tipe kategori harus income atau expense.');
  }

  // Check if a global or user-owned category with same name & type already exists
  const [existing] = await pool.query(
    `SELECT id, user_id, name, type, color
     FROM categories
     WHERE type = ? AND LOWER(name) = LOWER(?) AND (user_id IS NULL OR user_id = ?)
     ORDER BY user_id IS NULL DESC
     LIMIT 1`,
    [type, cleanName, userId]
  );

  if (existing.length > 0) {
    return existing[0];
  }

  const chosenColor = color || pickColor(cleanName);
  const [result] = await pool.query(
    'INSERT INTO categories (user_id, name, type, color) VALUES (?, ?, ?, ?)',
    [userId, cleanName, type, chosenColor]
  );

  return {
    id: result.insertId,
    user_id: userId,
    name: cleanName,
    type,
    color: chosenColor,
  };
}

router.use(authenticate);

router.get('/', async (req, res) => {
  try {
    const { type } = req.query;
    const params = [req.user.id];
    let typeClause = '';
    if (type === 'income' || type === 'expense') {
      typeClause = 'AND type = ?';
      params.push(type);
    }

    const [rows] = await pool.query(
      `SELECT id, user_id, name, type, color, (user_id IS NOT NULL) AS is_custom
       FROM categories
       WHERE (user_id IS NULL OR user_id = ?) ${typeClause}
       ORDER BY is_custom ASC, name ASC`,
      params
    );

    res.json({ categories: rows });
  } catch (err) {
    console.error('Get categories error:', err);
    res.status(500).json({ error: 'Gagal memuat kategori.' });
  }
});

router.post('/', async (req, res) => {
  try {
    const { name, type, color } = req.body;
    if (!name || !['income', 'expense'].includes(type)) {
      return res.status(400).json({ error: 'Nama dan tipe kategori (income/expense) wajib diisi.' });
    }

    const category = await findOrCreateUserCategory(req.user.id, name, type, color);
    res.status(201).json({ category });
  } catch (err) {
    console.error('Create category error:', err);
    res.status(400).json({ error: err.message || 'Gagal membuat kategori.' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const categoryId = Number(req.params.id);
    const [rows] = await pool.query(
      'SELECT id, user_id FROM categories WHERE id = ? LIMIT 1',
      [categoryId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Kategori tidak ditemukan.' });
    }
    if (rows[0].user_id !== req.user.id) {
      return res.status(403).json({ error: 'Anda hanya dapat menghapus kategori buatan sendiri.' });
    }

    const [txRows] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM transactions WHERE category_id = ?',
      [categoryId]
    );
    if (txRows[0].cnt > 0) {
      return res.status(409).json({
        error: 'Kategori ini masih digunakan oleh transaksi. Hapus atau ubah transaksinya terlebih dahulu.',
      });
    }

    await pool.query('DELETE FROM categories WHERE id = ? AND user_id = ?', [categoryId, req.user.id]);
    res.json({ message: 'Kategori berhasil dihapus.' });
  } catch (err) {
    console.error('Delete category error:', err);
    res.status(500).json({ error: 'Gagal menghapus kategori.' });
  }
});

module.exports = { router, findOrCreateUserCategory };
