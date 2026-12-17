const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

/**
 * Hash a plaintext password with a random 16-byte salt using scrypt.
 * @param {string} password
 * @returns {string}
 */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * Verify a plaintext password against a stored salt:hash string.
 * @param {string} password
 * @param {string} stored
 * @returns {boolean}
 */
function verifyPassword(password, stored) {
  const [salt, key] = String(stored).split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

/**
 * Create an HTTP-friendly error with status code.
 */
class AppError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

/**
 * Initialize SQLite database, apply schema, and seed sample data if empty.
 * @param {string} dbPath
 */
function createDatabase(dbPath) {
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schemaSql);

  seedIfEmpty(db);
  return db;
}

function seedIfEmpty(db) {
  const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (userCount === 0) {
    const insertUser = db.prepare(
      `INSERT INTO users (username, password_hash, full_name, email, phone, role)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    insertUser.run('admin', hashPassword('admin1234'), 'ผู้ดูแลระบบ ห้องสมุด', 'admin@library.local', '081-000-0001', 'admin');
    insertUser.run('somchai', hashPassword('123456'), 'สมชาย ใจดี', 'somchai@example.com', '089-123-4567', 'member');
    insertUser.run('suda', hashPassword('123456'), 'สุดา รักการอ่าน', 'suda@example.com', '086-765-4321', 'member');
  }

  const bookCount = db.prepare('SELECT COUNT(*) AS cnt FROM books').get().cnt;
  if (bookCount === 0) {
    const insertBook = db.prepare(
      `INSERT INTO books (isbn, title, author, category, status)
       VALUES (?, ?, ?, ?, ?)`
    );
    insertBook.run('978-616-001-001', 'การเขียนโปรแกรมแอปพลิเคชันมือถือสมัยใหม่', 'ดร.กิตติพงษ์ พัฒนา', 'เทคโนโลยีสารสนเทศ', 'available');
    insertBook.run('978-616-001-002', 'พื้นฐานฐานข้อมูลและการออกแบบ SQL', 'อ.วรรณา ดาต้าเบส', 'ฐานข้อมูล', 'borrowed');
    insertBook.run('978-616-001-003', 'พัฒนาเว็บด้วย JavaScript & Node.js', 'ณัฐพล โค้ดดิ้ง', 'เขียนโปรแกรม', 'available');
    insertBook.run('978-616-001-004', 'UI/UX Design สำหรับอุปกรณ์พกพา', 'ปิยะธิดา ดีไซน์', 'การออกแบบ', 'available');
    insertBook.run('978-616-001-005', 'โครงสร้างข้อมูลและอัลกอริทึม', 'รศ.สมศักดิ์ วิทยาการ', 'วิทยาการคอมพิวเตอร์', 'borrowed');
    insertBook.run('978-616-001-006', 'ความมั่นคงปลอดภัยไซเบอร์เบื้องต้น', 'พลวัตร เซเคียว', 'เครือข่ายและความปลอดภัย', 'available');
  }

  const recordCount = db.prepare('SELECT COUNT(*) AS cnt FROM borrow_records').get().cnt;
  if (recordCount === 0) {
    const somchai = db.prepare('SELECT id FROM users WHERE username = ?').get('somchai');
    const suda = db.prepare('SELECT id FROM users WHERE username = ?').get('suda');
    const book2 = db.prepare('SELECT id FROM books WHERE isbn = ?').get('978-616-001-002');
    const book5 = db.prepare('SELECT id FROM books WHERE isbn = ?').get('978-616-001-005');
    const book1 = db.prepare('SELECT id FROM books WHERE isbn = ?').get('978-616-001-001');

    const insertRecord = db.prepare(
      `INSERT INTO borrow_records (user_id, book_id, borrow_date, due_date, return_date, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );

    if (somchai && book2) {
      insertRecord.run(somchai.id, book2.id, '2026-12-10', '2026-12-17', null, 'borrowed', 'ยืมเพื่อทำโครงงานฐานข้อมูล');
    }
    if (suda && book5) {
      insertRecord.run(suda.id, book5.id, '2026-12-08', '2026-12-15', null, 'borrowed', 'เตรียมสอบปลายภาค');
    }
    if (somchai && book1) {
      insertRecord.run(somchai.id, book1.id, '2026-11-20', '2026-11-27', '2026-11-25', 'returned', 'คืนตรงเวลา');
    }
  }
}

/**
 * Format local YYYY-MM-DD date string with optional offset in days.
 */
function formatDateOffset(days = 0) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Execute a callback inside an immediate SQLite transaction.
 */
function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch (_) {
      // Ignore rollback error if transaction already closed
    }
    throw err;
  }
}

module.exports = {
  AppError,
  createDatabase,
  formatDateOffset,
  hashPassword,
  verifyPassword,
  withTransaction
};
