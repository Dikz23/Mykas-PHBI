const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const { pool, dbConfig } = require('./db');

const DEFAULT_CATEGORIES = [
  // Income
  { name: 'Gaji', type: 'income', color: '#10b981' },
  { name: 'Bonus', type: 'income', color: '#34d399' },
  { name: 'Usaha / Freelance', type: 'income', color: '#059669' },
  { name: 'Investasi', type: 'income', color: '#14b8a6' },
  { name: 'Pemasukan Lainnya', type: 'income', color: '#06b6d4' },
  // Expense
  { name: 'Makanan & Minuman', type: 'expense', color: '#f43f5e' },
  { name: 'Transportasi', type: 'expense', color: '#fb923c' },
  { name: 'Tagihan & Utilitas', type: 'expense', color: '#eab308' },
  { name: 'Belanja', type: 'expense', color: '#a855f7' },
  { name: 'Kesehatan', type: 'expense', color: '#ec4899' },
  { name: 'Hiburan', type: 'expense', color: '#6366f1' },
  { name: 'Pendidikan', type: 'expense', color: '#3b82f6' },
  { name: 'Pengeluaran Lainnya', type: 'expense', color: '#64748b' },
];

async function initDatabase() {
  // Buat database jika belum ada (menyertakan SSL untuk TiDB Cloud / Aiven)
  try {
    const bootstrapConn = await mysql.createConnection({
      host: dbConfig.host,
      port: dbConfig.port,
      user: dbConfig.user,
      password: dbConfig.password,
      ...(dbConfig.ssl && { ssl: dbConfig.ssl }),
    });

    try {
      await bootstrapConn.query(
        `CREATE DATABASE IF NOT EXISTS \`${dbConfig.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
    } finally {
      await bootstrapConn.end();
    }
  } catch (err) {
    // Abaikan jika database sudah dibuat manual di Cloud MySQL
    console.warn('Bootstrap database check skipped:', err.message);
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      email VARCHAR(150) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      role ENUM('user', 'admin') NOT NULL DEFAULT 'user',
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      google_id VARCHAR(120) NULL,
      reset_token VARCHAR(20) NULL,
      reset_expires DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Ensure auth extension columns exist on existing users table
  const userExtCols = [
    { name: 'google_id', ddl: 'ADD COLUMN google_id VARCHAR(120) NULL AFTER password_hash' },
    { name: 'reset_token', ddl: 'ADD COLUMN reset_token VARCHAR(20) NULL AFTER google_id' },
    { name: 'reset_expires', ddl: 'ADD COLUMN reset_expires DATETIME NULL AFTER reset_token' },
  ];
  for (const col of userExtCols) {
    const [found] = await pool.query(`SHOW COLUMNS FROM users LIKE '${col.name}'`);
    if (found.length === 0) {
      await pool.query(`ALTER TABLE users ${col.ddl}`);
    }
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS categories (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NULL,
      name VARCHAR(80) NOT NULL,
      type ENUM('income', 'expense') NOT NULL,
      color VARCHAR(20) NOT NULL DEFAULT '#6366f1',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_categories_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE KEY uq_category_scope (user_id, name, type)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS transactions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      category_id INT NOT NULL,
      type ENUM('income', 'expense') NOT NULL,
      amount DECIMAL(15, 2) NOT NULL,
      description VARCHAR(255) DEFAULT '',
      transaction_date DATE NOT NULL,
      status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_transactions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_transactions_category FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT,
      INDEX idx_transactions_user_date (user_id, transaction_date),
      INDEX idx_transactions_type (type),
      INDEX idx_transactions_status (status)
    )
  `);

  // Ensure status column exists if upgrading an existing table
  const [statusCol] = await pool.query("SHOW COLUMNS FROM transactions LIKE 'status'");
  if (statusCol.length === 0) {
    await pool.query(
      "ALTER TABLE transactions ADD COLUMN status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'approved' AFTER transaction_date"
    );
  }

  // Seed default global categories if none exist
  const [catRows] = await pool.query('SELECT COUNT(*) AS cnt FROM categories WHERE user_id IS NULL');
  if (catRows[0].cnt === 0) {
    for (const cat of DEFAULT_CATEGORIES) {
      await pool.query(
        'INSERT IGNORE INTO categories (user_id, name, type, color) VALUES (NULL, ?, ?, ?)',
        [cat.name, cat.type, cat.color]
      );
    }
  }

  // Seed default admin and demo user if users table is empty
  const [userRows] = await pool.query('SELECT COUNT(*) AS cnt FROM users');
  if (userRows[0].cnt === 0) {
    const adminHash = await bcrypt.hash('admin123', 10);
    const userHash = await bcrypt.hash('user123', 10);

    await pool.query(
      'INSERT INTO users (name, email, password_hash, role, is_active) VALUES (?, ?, ?, ?, 1)',
      ['Administrator', 'admin@mykas.com', adminHash, 'admin']
    );

    const [demoRes] = await pool.query(
      'INSERT INTO users (name, email, password_hash, role, is_active) VALUES (?, ?, ?, ?, 1)',
      ['Budi Santoso', 'user@mykas.com', userHash, 'user']
    );

    const demoUserId = demoRes.insertId;
    const [allCats] = await pool.query('SELECT id, name, type FROM categories WHERE user_id IS NULL');
    const findCat = (name, type) => {
      const found = allCats.find((c) => c.name === name && c.type === type);
      return found ? found.id : allCats.find((c) => c.type === type)?.id;
    };

    const now = new Date();
    const fmt = (monthsAgo, day) => {
      const d = new Date(now.getFullYear(), now.getMonth() - monthsAgo, day);
      return d.toISOString().slice(0, 10);
    };

    const sampleTx = [
      { type: 'income', cat: 'Gaji', amount: 8500000, desc: 'Gaji Bulanan', date: fmt(2, 1) },
      { type: 'expense', cat: 'Makanan & Minuman', amount: 1850000, desc: 'Belanja & Makan Bulanan', date: fmt(2, 10) },
      { type: 'expense', cat: 'Tagihan & Utilitas', amount: 950000, desc: 'Listrik, Air & Internet', date: fmt(2, 15) },
      { type: 'income', cat: 'Gaji', amount: 8500000, desc: 'Gaji Bulanan', date: fmt(1, 1) },
      { type: 'income', cat: 'Usaha / Freelance', amount: 2200000, desc: 'Proyek Desain Web', date: fmt(1, 12) },
      { type: 'expense', cat: 'Makanan & Minuman', amount: 2100000, desc: 'Konsumsi Harian', date: fmt(1, 14) },
      { type: 'expense', cat: 'Transportasi', amount: 750000, desc: 'BBM & Tol', date: fmt(1, 18) },
      { type: 'expense', cat: 'Hiburan', amount: 600000, desc: 'Nonton & Langganan Streaming', date: fmt(1, 22) },
      { type: 'income', cat: 'Gaji', amount: 8500000, desc: 'Gaji Bulanan', date: fmt(0, 1) },
      { type: 'income', cat: 'Bonus', amount: 1500000, desc: 'Bonus Kinerja', date: fmt(0, 5) },
      { type: 'expense', cat: 'Makanan & Minuman', amount: 1450000, desc: 'Makan & Kopi', date: fmt(0, 8) },
      { type: 'expense', cat: 'Tagihan & Utilitas', amount: 980000, desc: 'Listrik & Internet', date: fmt(0, 10) },
      { type: 'expense', cat: 'Belanja', amount: 1200000, desc: 'Kebutuhan Rumah Tangga', date: fmt(0, 12) },
    ];

    for (const tx of sampleTx) {
      const catId = findCat(tx.cat, tx.type);
      if (catId) {
        await pool.query(
          "INSERT INTO transactions (user_id, category_id, type, amount, description, transaction_date, status) VALUES (?, ?, ?, ?, ?, ?, 'approved')",
          [demoUserId, catId, tx.type, tx.amount, tx.desc, tx.date]
        );
      }
    }
  }
}

if (require.main === module) {
  initDatabase()
    .then(() => {
      console.log('MySQL database initialized successfully.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Failed to initialize MySQL database:', err.message);
      process.exit(1);
    });
}

module.exports = { initDatabase };