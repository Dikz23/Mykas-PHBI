const path = require('path');
const express = require('express');
const cors = require('cors');
require('dotenv').config();

const { initDatabase } = require('./config/initDb');
const authRoutes = require('./routes/auth');
const { router: categoryRoutes } = require('./routes/categories');
const transactionRoutes = require('./routes/transactions');
const adminRoutes = require('./routes/admin');

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// Pastikan DB terinisialisasi sebelum request API diproses di Vercel
let dbInitialized = false;
app.use('/api', async (req, res, next) => {
  if (!dbInitialized) {
    try {
      await initDatabase();
      dbInitialized = true;
    } catch (err) {
      console.error('Database init error:', err.message);
    }
  }
  next();
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/admin', adminRoutes);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'PHBI Kas API' });
});

// Clean Page Routes
app.get('/welcome', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'landing.html'));
});

app.get('/landing', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'landing.html'));
});

app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'login.html'));
});

app.get('/admin/login', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'admin-login.html'));
});

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'admin.html'));
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

if (!process.env.VERCEL) {
  initDatabase()
    .then(() => {
      dbInitialized = true;
      console.log('MySQL database connected and initialized.');
    })
    .catch((err) => {
      console.error('Warning: Could not initialize MySQL database on startup:', err.message);
    });

  app.listen(PORT, () => {
    console.log(`PHBI Kas server berjalan di http://localhost:${PORT}`);
  });
}

module.exports = app;