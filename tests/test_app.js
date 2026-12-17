const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { EventEmitter } = require('node:events');
const { createApp } = require('../server');

function createTestHarness() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-test-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const { db, requestListener } = createApp({ dbPath, secret: 'test-secret-key' });

  async function request(urlPath, { method = 'GET', body, token } = {}) {
    const req = new EventEmitter();
    req.url = urlPath;
    req.method = method;
    req.headers = { host: 'localhost' };
    if (token) req.headers.authorization = `Bearer ${token}`;

    return new Promise((resolve, reject) => {
      const chunks = [];
      let statusCode = 200;
      const responseHeaders = {};

      const res = {
        writeHead(code, headers = {}) {
          statusCode = code;
          for (const [k, v] of Object.entries(headers)) {
            responseHeaders[k.toLowerCase()] = v;
          }
        },
        end(data) {
          if (data) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
          const text = Buffer.concat(chunks).toString('utf8');
          let parsed = text;
          if ((responseHeaders['content-type'] || '').includes('application/json')) {
            try {
              parsed = JSON.parse(text);
            } catch {
              // keep raw text
            }
          }
          resolve({ status: statusCode, headers: responseHeaders, data: parsed });
        }
      };

      requestListener(req, res).catch(reject);

      queueMicrotask(() => {
        if (body !== undefined) {
          req.emit('data', Buffer.from(JSON.stringify(body)));
        }
        req.emit('end');
      });
    });
  }

  return {
    request,
    cleanup: () => {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  };
}

test('2.2 - 2.4 End-to-End Library Web App Verification', async (t) => {
  const ctx = createTestHarness();
  t.after(() => ctx.cleanup());

  let memberToken = '';
  let adminToken = '';
  let newBookId = 0;
  let borrowRecordId = 0;

  await t.test('2.2.3 & 2.2.6 & 2.2.7: Serve home HTML and list seeded books with statuses', async () => {
    const htmlRes = await ctx.request('/');
    assert.equal(htmlRes.status, 200);
    assert.match(htmlRes.data, /Smart Library/);

    const booksRes = await ctx.request('/api/books');
    assert.equal(booksRes.status, 200);
    assert.ok(booksRes.data.books.length >= 6);
    assert.ok(booksRes.data.books.some((b) => b.status === 'available'));
    assert.ok(booksRes.data.books.some((b) => b.status === 'borrowed'));
  });

  await t.test('2.2.4 & 2.3.2: Member registration rejects incomplete fields and succeeds when valid', async () => {
    const bad = await ctx.request('/api/auth/register', {
      method: 'POST',
      body: { username: 'anant', password: '', fullName: '', email: 'bad', phone: '' }
    });
    assert.equal(bad.status, 400);

    const ok = await ctx.request('/api/auth/register', {
      method: 'POST',
      body: {
        username: 'anant01',
        password: 'password123',
        fullName: 'อนันต์ ทดสอบระบบ',
        email: 'anant@example.com',
        phone: '081-222-3333'
      }
    });
    assert.equal(ok.status, 201);
    assert.equal(ok.data.user.role, 'member');
    assert.ok(ok.data.token);

    const dup = await ctx.request('/api/auth/register', {
      method: 'POST',
      body: {
        username: 'anant01',
        password: 'password123',
        fullName: 'ซ้ำ',
        email: 'anant2@example.com',
        phone: '081-222-3334'
      }
    });
    assert.equal(dup.status, 409);
  });

  await t.test('2.2.5: Member login succeeds and rejects wrong password', async () => {
    const wrong = await ctx.request('/api/auth/login', {
      method: 'POST',
      body: { username: 'anant01', password: 'wrong' }
    });
    assert.equal(wrong.status, 401);

    const login = await ctx.request('/api/auth/login', {
      method: 'POST',
      body: { username: 'anant01', password: 'password123' }
    });
    assert.equal(login.status, 200);
    memberToken = login.data.token;
    assert.ok(memberToken);
  });

  await t.test('2.2.8 & 2.3.2: Borrow available book succeeds, double-borrowing borrowed book fails', async () => {
    const booksRes = await ctx.request('/api/books?status=available');
    const targetBook = booksRes.data.books[0];
    assert.ok(targetBook);

    const borrow1 = await ctx.request('/api/borrow', {
      method: 'POST',
      token: memberToken,
      body: { bookId: targetBook.id, days: 7, notes: 'ทดสอบยืม' }
    });
    assert.equal(borrow1.status, 201);
    borrowRecordId = borrow1.data.record.id;

    // Attempting to borrow the same already-borrowed book must fail with 409
    const borrow2 = await ctx.request('/api/borrow', {
      method: 'POST',
      token: memberToken,
      body: { bookId: targetBook.id, days: 7 }
    });
    assert.equal(borrow2.status, 409);
    assert.match(borrow2.data.error, /ถูกยืมไปแล้ว/);
  });

  await t.test('2.2.9 & 2.2.10: Return book updates status and appears in history', async () => {
    const before = await ctx.request('/api/my-borrows', { token: memberToken });
    assert.equal(before.status, 200);
    assert.equal(before.data.active.length, 1);

    const ret = await ctx.request('/api/return', {
      method: 'POST',
      token: memberToken,
      body: { recordId: borrowRecordId }
    });
    assert.equal(ret.status, 200);
    assert.equal(ret.data.record.status, 'returned');

    // Returning again must fail cleanly
    const retAgain = await ctx.request('/api/return', {
      method: 'POST',
      token: memberToken,
      body: { recordId: borrowRecordId }
    });
    assert.equal(retAgain.status, 409);

    const after = await ctx.request('/api/my-borrows', { token: memberToken });
    assert.equal(after.data.active.length, 0);
    assert.equal(after.data.history.length, 1);
    assert.equal(after.data.history[0].status, 'returned');
  });

  await t.test('2.2.11: Member cannot access admin routes; admin login succeeds', async () => {
    const forbidden = await ctx.request('/api/admin/members', { token: memberToken });
    assert.equal(forbidden.status, 403);

    const memberAsAdmin = await ctx.request('/api/admin/login', {
      method: 'POST',
      body: { username: 'anant01', password: 'password123' }
    });
    assert.equal(memberAsAdmin.status, 403);

    const adminLogin = await ctx.request('/api/admin/login', {
      method: 'POST',
      body: { username: 'admin', password: 'admin1234' }
    });
    assert.equal(adminLogin.status, 200);
    adminToken = adminLogin.data.token;
    assert.ok(adminToken);
  });

  await t.test('2.2.12 & 2.2.13 & 2.2.14: Admin views members, adds book, views borrowed books', async () => {
    const members = await ctx.request('/api/admin/members', { token: adminToken });
    assert.equal(members.status, 200);
    assert.ok(members.data.members.some((m) => m.username === 'anant01'));

    const incompleteBook = await ctx.request('/api/admin/books', {
      method: 'POST',
      token: adminToken,
      body: { isbn: '', title: 'ไม่มี ISBN', author: 'ผู้แต่ง', category: 'ทั่วไป' }
    });
    assert.equal(incompleteBook.status, 400);

    const addBook = await ctx.request('/api/admin/books', {
      method: 'POST',
      token: adminToken,
      body: {
        isbn: '978-616-999-888',
        title: 'คู่มือทดสอบซอฟต์แวร์บนเว็บและมือถือ',
        author: 'อ.ทดสอบ คุณภาพ',
        category: 'วิศวกรรมซอฟต์แวร์'
      }
    });
    assert.equal(addBook.status, 201);
    newBookId = addBook.data.book.id;
    assert.equal(addBook.data.book.status, 'available');

    // Member borrows the newly added book, admin checks borrowed list
    const borrowNew = await ctx.request('/api/borrow', {
      method: 'POST',
      token: memberToken,
      body: { bookId: newBookId, days: 5 }
    });
    assert.equal(borrowNew.status, 201);

    const borrowedList = await ctx.request('/api/admin/borrowed', { token: adminToken });
    assert.equal(borrowedList.status, 200);
    assert.ok(borrowedList.data.borrowed.some((r) => r.book_id === newBookId && r.username === 'anant01'));
  });
});
