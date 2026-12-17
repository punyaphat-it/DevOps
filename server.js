const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');
const {
  AppError,
  createDatabase,
  formatDateOffset,
  hashPassword,
  verifyPassword,
  withTransaction
} = require('./db');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new AppError('ขนาดข้อมูลคำขอใหญ่เกินกำหนด', 413));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new AppError('รูปแบบข้อมูล JSON ไม่ถูกต้อง', 400));
      }
    });
    req.on('error', () => reject(new AppError('ไม่สามารถอ่านข้อมูลคำขอได้', 400)));
  });
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function signToken(payload, secret) {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token, secret) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expected = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    createdAt: row.created_at
  };
}

function requireText(value, fieldLabel) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new AppError(`กรุณากรอก${fieldLabel}`, 400);
  }
  return value.trim();
}

function createApp(options = {}) {
  const dbPath = options.dbPath || path.join(__dirname, 'data', 'library.db');
  const secret = options.secret || process.env.APP_SECRET || crypto.randomBytes(32).toString('hex');
  const publicDir = path.join(__dirname, 'public');
  const db = createDatabase(dbPath);

  function getAuthUser(req) {
    let token = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else {
      const cookies = parseCookies(req.headers.cookie);
      token = cookies.lib_session;
    }
    const payload = verifyToken(token, secret);
    if (!payload) return null;
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.userId);
    return user || null;
  }

  function requireAuth(req, requiredRole = null) {
    const user = getAuthUser(req);
    if (!user) {
      throw new AppError('กรุณาเข้าสู่ระบบก่อนทำรายการ', 401);
    }
    if (requiredRole && user.role !== requiredRole) {
      throw new AppError('ไม่มีสิทธิ์เข้าถึงส่วนของผู้ดูแลระบบ', 403);
    }
    return user;
  }

  function issueSessionCookie(user) {
    const token = signToken(
      { userId: user.id, role: user.role, exp: Date.now() + 1000 * 60 * 60 * 24 },
      secret
    );
    return {
      token,
      cookie: `lib_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`
    };
  }

  async function handleApi(req, res, urlObj) {
    const { pathname, searchParams } = urlObj;
    const method = req.method;

    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, database: 'connected' });
    }

    if (method === 'GET' && pathname === '/api/me') {
      const user = getAuthUser(req);
      return sendJson(res, 200, { user: sanitizeUser(user) });
    }

    // 2.2.4 สมัครสมาชิกเพื่อใช้งานระบบ
    if (method === 'POST' && pathname === '/api/auth/register') {
      const body = await readJsonBody(req);
      const username = requireText(body.username, 'ชื่อผู้ใช้ (Username)');
      const password = requireText(body.password, 'รหัสผ่าน');
      const fullName = requireText(body.fullName, 'ชื่อ-นามสกุล');
      const email = requireText(body.email, 'อีเมล');
      const phone = requireText(body.phone, 'เบอร์โทรศัพท์');

      if (username.length < 3) {
        throw new AppError('ชื่อผู้ใช้ต้องมีอย่างน้อย 3 ตัวอักษร', 400);
      }
      if (password.length < 4) {
        throw new AppError('รหัสผ่านต้องมีอย่างน้อย 4 ตัวอักษร', 400);
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new AppError('รูปแบบอีเมลไม่ถูกต้อง', 400);
      }

      const existing = db.prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)').get(username);
      if (existing) {
        throw new AppError('ชื่อผู้ใช้นี้ถูกใช้งานแล้ว กรุณาใช้ชื่ออื่น', 409);
      }

      const result = db.prepare(
        `INSERT INTO users (username, password_hash, full_name, email, phone, role)
         VALUES (?, ?, ?, ?, ?, 'member')`
      ).run(username, hashPassword(password), fullName, email, phone);

      const newUser = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
      const session = issueSessionCookie(newUser);
      return sendJson(
        res,
        201,
        { message: 'สมัครสมาชิกสำเร็จ', user: sanitizeUser(newUser), token: session.token },
        { 'Set-Cookie': session.cookie }
      );
    }

    // 2.2.5 เข้าสู่ระบบของสมาชิก
    if (method === 'POST' && pathname === '/api/auth/login') {
      const body = await readJsonBody(req);
      const username = requireText(body.username, 'ชื่อผู้ใช้');
      const password = requireText(body.password, 'รหัสผ่าน');

      const user = db.prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)').get(username);
      if (!user || !verifyPassword(password, user.password_hash)) {
        throw new AppError('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง', 401);
      }
      if (user.role === 'admin') {
        throw new AppError('บัญชีนี้เป็นผู้ดูแลระบบ กรุณาเข้าสู่ระบบที่หน้าผู้ดูแลระบบ', 403);
      }

      const session = issueSessionCookie(user);
      return sendJson(
        res,
        200,
        { message: 'เข้าสู่ระบบสมาชิกสำเร็จ', user: sanitizeUser(user), token: session.token },
        { 'Set-Cookie': session.cookie }
      );
    }

    // 2.2.11 การเข้าสู่ระบบของผู้ดูแลระบบ
    if (method === 'POST' && pathname === '/api/admin/login') {
      const body = await readJsonBody(req);
      const username = requireText(body.username, 'ชื่อผู้ใช้ผู้ดูแลระบบ');
      const password = requireText(body.password, 'รหัสผ่าน');

      const user = db.prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)').get(username);
      if (!user || !verifyPassword(password, user.password_hash)) {
        throw new AppError('ชื่อผู้ใช้หรือรหัสผ่านผู้ดูแลระบบไม่ถูกต้อง', 401);
      }
      if (user.role !== 'admin') {
        throw new AppError('บัญชีนี้ไม่มีสิทธิ์ผู้ดูแลระบบ', 403);
      }

      const session = issueSessionCookie(user);
      return sendJson(
        res,
        200,
        { message: 'เข้าสู่ระบบผู้ดูแลระบบสำเร็จ', user: sanitizeUser(user), token: session.token },
        { 'Set-Cookie': session.cookie }
      );
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      return sendJson(
        res,
        200,
        { message: 'ออกจากระบบเรียบร้อยแล้ว' },
        { 'Set-Cookie': 'lib_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' }
      );
    }

    // 2.2.6 & 2.2.7 แสดงรายการหนังสือทั้งหมดและสถานะ
    if (method === 'GET' && pathname === '/api/books') {
      const q = (searchParams.get('q') || '').trim();
      const status = (searchParams.get('status') || '').trim();
      const category = (searchParams.get('category') || '').trim();

      const conditions = [];
      const params = [];

      if (q) {
        conditions.push('(title LIKE ? OR author LIKE ? OR isbn LIKE ?)');
        const like = `%${q}%`;
        params.push(like, like, like);
      }
      if (status === 'available' || status === 'borrowed') {
        conditions.push('status = ?');
        params.push(status);
      }
      if (category) {
        conditions.push('category = ?');
        params.push(category);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const books = db.prepare(
        `SELECT b.*,
                (SELECT u.full_name
                 FROM borrow_records br
                 JOIN users u ON u.id = br.user_id
                 WHERE br.book_id = b.id AND br.status = 'borrowed'
                 ORDER BY br.id DESC LIMIT 1) AS borrower_name,
                (SELECT br.due_date
                 FROM borrow_records br
                 WHERE br.book_id = b.id AND br.status = 'borrowed'
                 ORDER BY br.id DESC LIMIT 1) AS due_date
         FROM books b
         ${whereClause}
         ORDER BY b.id DESC`
      ).all(...params);

      const summary = db.prepare(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END) AS available,
           SUM(CASE WHEN status = 'borrowed' THEN 1 ELSE 0 END) AS borrowed
         FROM books`
      ).get();

      const categories = db.prepare('SELECT DISTINCT category FROM books ORDER BY category ASC')
        .all()
        .map((r) => r.category);

      return sendJson(res, 200, {
        books,
        summary: {
          total: summary.total || 0,
          available: summary.available || 0,
          borrowed: summary.borrowed || 0
        },
        categories
      });
    }

    // 2.2.8 หน้าจอการยืมหนังสือ
    if (method === 'POST' && pathname === '/api/borrow') {
      const user = requireAuth(req);
      const body = await readJsonBody(req);
      const bookId = Number(body.bookId);
      const days = body.days === undefined ? 7 : Number(body.days);
      const notes = typeof body.notes === 'string' ? body.notes.trim() : '';

      if (!Number.isInteger(bookId) || bookId <= 0) {
        throw new AppError('กรุณาเลือกหนังสือที่ต้องการยืม', 400);
      }
      if (!Number.isInteger(days) || days < 1 || days > 30) {
        throw new AppError('จำนวนวันยืมต้องอยู่ระหว่าง 1 ถึง 30 วัน', 400);
      }

      const record = withTransaction(db, () => {
        const book = db.prepare('SELECT * FROM books WHERE id = ?').get(bookId);
        if (!book) {
          throw new AppError('ไม่พบข้อมูลหนังสือที่เลือก', 404);
        }
        if (book.status !== 'available') {
          throw new AppError('หนังสือเล่มนี้ถูกยืมไปแล้ว ไม่สามารถยืมซ้ำได้', 409);
        }

        const borrowDate = formatDateOffset(0);
        const dueDate = formatDateOffset(days);

        db.prepare(`UPDATE books SET status = 'borrowed' WHERE id = ?`).run(bookId);
        const insert = db.prepare(
          `INSERT INTO borrow_records (user_id, book_id, borrow_date, due_date, status, notes)
           VALUES (?, ?, ?, ?, 'borrowed', ?)`
        ).run(user.id, bookId, borrowDate, dueDate, notes);

        return db.prepare(
          `SELECT br.*, b.title, b.author, b.isbn
           FROM borrow_records br
           JOIN books b ON b.id = br.book_id
           WHERE br.id = ?`
        ).get(insert.lastInsertRowid);
      });

      return sendJson(res, 201, {
        message: 'ทำรายการยืมหนังสือสำเร็จ',
        record
      });
    }

    // 2.2.9 หน้าจอการคืนหนังสือ
    if (method === 'POST' && pathname === '/api/return') {
      const user = requireAuth(req);
      const body = await readJsonBody(req);
      const recordId = Number(body.recordId);

      if (!Number.isInteger(recordId) || recordId <= 0) {
        throw new AppError('กรุณาเลือกรายการหนังสือที่ต้องการคืน', 400);
      }

      const updated = withTransaction(db, () => {
        const record = db.prepare('SELECT * FROM borrow_records WHERE id = ?').get(recordId);
        if (!record) {
          throw new AppError('ไม่พบรายการยืมหนังสือนี้', 404);
        }
        if (record.user_id !== user.id && user.role !== 'admin') {
          throw new AppError('คุณไม่มีสิทธิ์คืนรายการยืมของผู้อื่น', 403);
        }
        if (record.status !== 'borrowed') {
          throw new AppError('รายการนี้ได้ถูกคืนหนังสือเรียบร้อยแล้ว', 409);
        }

        const returnDate = formatDateOffset(0);
        db.prepare(
          `UPDATE borrow_records SET status = 'returned', return_date = ? WHERE id = ?`
        ).run(returnDate, recordId);
        db.prepare(`UPDATE books SET status = 'available' WHERE id = ?`).run(record.book_id);

        return db.prepare(
          `SELECT br.*, b.title, b.author, b.isbn
           FROM borrow_records br
           JOIN books b ON b.id = br.book_id
           WHERE br.id = ?`
        ).get(recordId);
      });

      return sendJson(res, 200, {
        message: 'คืนหนังสือเรียบร้อยแล้ว',
        record: updated
      });
    }

    // 2.2.9 & 2.2.10 รายการยืมปัจจุบัน และประวัติการยืม-คืนของสมาชิก
    if (method === 'GET' && pathname === '/api/my-borrows') {
      const user = requireAuth(req);
      const rows = db.prepare(
        `SELECT br.*, b.title, b.author, b.isbn, b.category
         FROM borrow_records br
         JOIN books b ON b.id = br.book_id
         WHERE br.user_id = ?
         ORDER BY CASE WHEN br.status = 'borrowed' THEN 0 ELSE 1 END, br.id DESC`
      ).all(user.id);

      const active = rows.filter((r) => r.status === 'borrowed');
      return sendJson(res, 200, { active, history: rows });
    }

    // 2.2.12 ผู้ดูแลระบบ: แสดงข้อมูลสมาชิก
    if (method === 'GET' && pathname === '/api/admin/members') {
      requireAuth(req, 'admin');
      const members = db.prepare(
        `SELECT u.id, u.username, u.full_name, u.email, u.phone, u.role, u.created_at,
                SUM(CASE WHEN br.status = 'borrowed' THEN 1 ELSE 0 END) AS active_borrows,
                COUNT(br.id) AS total_borrows
         FROM users u
         LEFT JOIN borrow_records br ON br.user_id = u.id
         WHERE u.role = 'member'
         GROUP BY u.id
         ORDER BY u.id DESC`
      ).all();

      return sendJson(res, 200, { members });
    }

    // 2.2.13 ผู้ดูแลระบบ: เพิ่มรายการหนังสือ
    if (method === 'POST' && pathname === '/api/admin/books') {
      requireAuth(req, 'admin');
      const body = await readJsonBody(req);
      const isbn = requireText(body.isbn, 'รหัส ISBN');
      const title = requireText(body.title, 'ชื่อหนังสือ');
      const author = requireText(body.author, 'ชื่อผู้แต่ง');
      const category = requireText(body.category, 'หมวดหมู่หนังสือ');

      const duplicate = db.prepare('SELECT id FROM books WHERE isbn = ?').get(isbn);
      if (duplicate) {
        throw new AppError('รหัส ISBN นี้มีอยู่ในระบบแล้ว', 409);
      }

      const result = db.prepare(
        `INSERT INTO books (isbn, title, author, category, status)
         VALUES (?, ?, ?, ?, 'available')`
      ).run(isbn, title, author, category);

      const book = db.prepare('SELECT * FROM books WHERE id = ?').get(result.lastInsertRowid);
      return sendJson(res, 201, {
        message: 'เพิ่มรายการหนังสือสำเร็จ',
        book
      });
    }

    // 2.2.14 ผู้ดูแลระบบ: แสดงรายการหนังสือที่ถูกยืม
    if (method === 'GET' && pathname === '/api/admin/borrowed') {
      requireAuth(req, 'admin');
      const today = formatDateOffset(0);
      const borrowed = db.prepare(
        `SELECT br.id AS record_id, br.borrow_date, br.due_date, br.notes,
                b.id AS book_id, b.isbn, b.title, b.author, b.category,
                u.id AS user_id, u.username, u.full_name, u.phone, u.email,
                CASE WHEN br.due_date < ? THEN 1 ELSE 0 END AS is_overdue
         FROM borrow_records br
         JOIN books b ON b.id = br.book_id
         JOIN users u ON u.id = br.user_id
         WHERE br.status = 'borrowed'
         ORDER BY br.due_date ASC, br.id DESC`
      ).all(today);

      return sendJson(res, 200, { borrowed });
    }

    throw new AppError('ไม่พบเส้นทาง API ที่ร้องขอ', 404);
  }

  function serveStatic(req, res, urlObj) {
    let relPath = urlObj.pathname === '/' ? '/index.html' : urlObj.pathname;
    const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
    const fullPath = path.join(publicDir, safePath);

    if (!fullPath.startsWith(publicDir) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
      const indexFile = path.join(publicDir, 'index.html');
      const html = fs.readFileSync(indexFile);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const data = fs.readFileSync(fullPath);
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  }

  async function requestListener(req, res) {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    try {
      if (urlObj.pathname.startsWith('/api/')) {
        await handleApi(req, res, urlObj);
      } else {
        serveStatic(req, res, urlObj);
      }
    } catch (err) {
      if (err instanceof AppError) {
        sendJson(res, err.statusCode, { error: err.message });
      } else {
        console.error('Unexpected server error:', err);
        sendJson(res, 500, { error: 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์' });
      }
    }
  }

  const server = http.createServer(requestListener);

  return { server, db, requestListener };
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const { server } = createApp();
  server.listen(port, '0.0.0.0', () => {
    console.log(`Library Web App running at http://localhost:${port}`);
  });
}

module.exports = { createApp };
