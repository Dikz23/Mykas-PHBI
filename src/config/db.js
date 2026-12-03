const mysql = require('mysql2/promise');
require('dotenv').config();

const isCloud = process.env.DB_SSL === 'true' || process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

const dbConfig = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'mykas_db',
  waitForConnections: true,
  connectionLimit: isCloud ? 5 : 10,
  queueLimit: 0,
  dateStrings: true,
  ...(isCloud && {
    ssl: {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: false,
    },
  }),
};

const pool = mysql.createPool(dbConfig);

module.exports = { pool, dbConfig };