const state = {
  user: null,
  books: [],
  summary: { total: 0, available: 0, borrowed: 0 },
  categories: [],
  myActiveBorrows: [],
  myHistory: [],
  historyFilter: 'all',
  bookFilter: { q: '', status: '', category: '' },
  adminMembers: [],
  adminBorrowed: [],
  adminTab: 'members',
  route: 'home'
};

let toastTimer = null;

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function showToast(message, type = 'success') {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = `toast ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add('hidden');
  }, 3200);
}

const USE_STATIC_ONLY = window.location.hostname.endsWith('github.io') || window.location.protocol === 'file:';
const STATIC_DB_KEY = 'smart_library_static_db_v1';
const STATIC_SESSION_KEY = 'smart_library_static_user_id';

function loadStaticDb() {
  try {
    const raw = localStorage.getItem(STATIC_DB_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore storage errors
  }
  const initial = {
    nextUserId: 4,
    nextBookId: 7,
    nextRecordId: 4,
    users: [
      { id: 1, username: 'admin', password: 'admin1234', full_name: 'ผู้ดูแลระบบ ห้องสมุด', email: 'admin@library.local', phone: '081-000-0001', role: 'admin', created_at: '2026-12-01' },
      { id: 2, username: 'somchai', password: '123456', full_name: 'สมชาย ใจดี', email: 'somchai@example.com', phone: '089-123-4567', role: 'member', created_at: '2026-12-01' },
      { id: 3, username: 'suda', password: '123456', full_name: 'สุดา รักการอ่าน', email: 'suda@example.com', phone: '086-765-4321', role: 'member', created_at: '2026-12-01' }
    ],
    books: [
      { id: 1, isbn: '978-616-001-001', title: 'การเขียนโปรแกรมแอปพลิเคชันมือถือสมัยใหม่', author: 'ดร.กิตติพงษ์ พัฒนา', category: 'เทคโนโลยีสารสนเทศ', status: 'available' },
      { id: 2, isbn: '978-616-001-002', title: 'พื้นฐานฐานข้อมูลและการออกแบบ SQL', author: 'อ.วรรณา ดาต้าเบส', category: 'ฐานข้อมูล', status: 'borrowed' },
      { id: 3, isbn: '978-616-001-003', title: 'พัฒนาเว็บด้วย JavaScript & Node.js', author: 'ณัฐพล โค้ดดิ้ง', category: 'เขียนโปรแกรม', status: 'available' },
      { id: 4, isbn: '978-616-001-004', title: 'UI/UX Design สำหรับอุปกรณ์พกพา', author: 'ปิยะธิดา ดีไซน์', category: 'การออกแบบ', status: 'available' },
      { id: 5, isbn: '978-616-001-005', title: 'โครงสร้างข้อมูลและอัลกอริทึม', author: 'รศ.สมศักดิ์ วิทยาการ', category: 'วิทยาการคอมพิวเตอร์', status: 'borrowed' },
      { id: 6, isbn: '978-616-001-006', title: 'ความมั่นคงปลอดภัยไซเบอร์เบื้องต้น', author: 'พลวัตร เซเคียว', category: 'เครือข่ายและความปลอดภัย', status: 'available' }
    ],
    records: [
      { id: 1, user_id: 2, book_id: 2, borrow_date: '2026-12-10', due_date: '2026-12-17', return_date: null, status: 'borrowed', notes: 'ยืมเพื่อทำโครงงานฐานข้อมูล' },
      { id: 2, user_id: 3, book_id: 5, borrow_date: '2026-12-08', due_date: '2026-12-15', return_date: null, status: 'borrowed', notes: 'เตรียมสอบปลายภาค' },
      { id: 3, user_id: 2, book_id: 1, borrow_date: '2026-11-20', due_date: '2026-11-27', return_date: '2026-11-25', status: 'returned', notes: 'คืนตรงเวลา' }
    ]
  };
  localStorage.setItem(STATIC_DB_KEY, JSON.stringify(initial));
  return initial;
}

function saveStaticDb(db) {
  localStorage.setItem(STATIC_DB_KEY, JSON.stringify(db));
}

function sanitizeStaticUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    fullName: u.full_name,
    email: u.email,
    phone: u.phone,
    role: u.role,
    createdAt: u.created_at
  };
}

function staticApi(url, options = {}) {
  const db = loadStaticDb();
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body ? JSON.parse(options.body) : {};
  const parsedUrl = new URL(url, 'http://localhost');
  const pathname = parsedUrl.pathname;
  const currentUserId = Number(localStorage.getItem(STATIC_SESSION_KEY) || 0);
  const currentUser = db.users.find((u) => u.id === currentUserId) || null;
  const today = formatDuePreview(0);

  if (method === 'GET' && pathname === '/api/me') {
    return { user: sanitizeStaticUser(currentUser) };
  }

  if (method === 'POST' && pathname === '/api/auth/register') {
    const username = String(body.username || '').trim();
    const password = String(body.password || '').trim();
    const fullName = String(body.fullName || '').trim();
    const email = String(body.email || '').trim();
    const phone = String(body.phone || '').trim();
    if (!username || !password || !fullName || !email || !phone) {
      throw new Error('กรุณากรอกข้อมูลให้ครบถ้วน');
    }
    if (username.length < 3) throw new Error('ชื่อผู้ใช้ต้องมีอย่างน้อย 3 ตัวอักษร');
    if (password.length < 4) throw new Error('รหัสผ่านต้องมีอย่างน้อย 4 ตัวอักษร');
    if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
      throw new Error('ชื่อผู้ใช้นี้ถูกใช้งานแล้ว กรุณาใช้ชื่ออื่น');
    }
    const newUser = {
      id: db.nextUserId++,
      username,
      password,
      full_name: fullName,
      email,
      phone,
      role: 'member',
      created_at: today
    };
    db.users.push(newUser);
    saveStaticDb(db);
    localStorage.setItem(STATIC_SESSION_KEY, String(newUser.id));
    return { message: 'สมัครสมาชิกสำเร็จ', user: sanitizeStaticUser(newUser) };
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    const username = String(body.username || '').trim();
    const password = String(body.password || '').trim();
    const user = db.users.find((u) => u.username.toLowerCase() === username.toLowerCase() && u.password === password);
    if (!user) throw new Error('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    if (user.role === 'admin') throw new Error('บัญชีนี้เป็นผู้ดูแลระบบ กรุณาเข้าสู่ระบบที่หน้าผู้ดูแลระบบ');
    localStorage.setItem(STATIC_SESSION_KEY, String(user.id));
    return { message: 'เข้าสู่ระบบสมาชิกสำเร็จ', user: sanitizeStaticUser(user) };
  }

  if (method === 'POST' && pathname === '/api/admin/login') {
    const username = String(body.username || '').trim();
    const password = String(body.password || '').trim();
    const user = db.users.find((u) => u.username.toLowerCase() === username.toLowerCase() && u.password === password);
    if (!user) throw new Error('ชื่อผู้ใช้หรือรหัสผ่านผู้ดูแลระบบไม่ถูกต้อง');
    if (user.role !== 'admin') throw new Error('บัญชีนี้ไม่มีสิทธิ์ผู้ดูแลระบบ');
    localStorage.setItem(STATIC_SESSION_KEY, String(user.id));
    return { message: 'เข้าสู่ระบบผู้ดูแลระบบสำเร็จ', user: sanitizeStaticUser(user) };
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    localStorage.removeItem(STATIC_SESSION_KEY);
    return { message: 'ออกจากระบบเรียบร้อยแล้ว' };
  }

  if (method === 'GET' && pathname === '/api/books') {
    const q = (parsedUrl.searchParams.get('q') || '').trim().toLowerCase();
    const status = (parsedUrl.searchParams.get('status') || '').trim();
    const category = (parsedUrl.searchParams.get('category') || '').trim();

    const books = db.books
      .filter((b) => {
        if (q && !(`${b.title} ${b.author} ${b.isbn}`.toLowerCase().includes(q))) return false;
        if ((status === 'available' || status === 'borrowed') && b.status !== status) return false;
        if (category && b.category !== category) return false;
        return true;
      })
      .map((b) => {
        const activeRec = db.records.find((r) => r.book_id === b.id && r.status === 'borrowed');
        const borrower = activeRec ? db.users.find((u) => u.id === activeRec.user_id) : null;
        return {
          ...b,
          borrower_name: borrower ? borrower.full_name : null,
          due_date: activeRec ? activeRec.due_date : null
        };
      })
      .sort((a, b) => b.id - a.id);

    const available = db.books.filter((b) => b.status === 'available').length;
    const borrowed = db.books.filter((b) => b.status === 'borrowed').length;
    const categories = [...new Set(db.books.map((b) => b.category))].sort();

    return {
      books,
      summary: { total: db.books.length, available, borrowed },
      categories
    };
  }

  if (!currentUser) throw new Error('กรุณาเข้าสู่ระบบก่อนทำรายการ');

  if (method === 'POST' && pathname === '/api/borrow') {
    const bookId = Number(body.bookId);
    const days = body.days === undefined ? 7 : Number(body.days);
    const notes = String(body.notes || '').trim();
    const book = db.books.find((b) => b.id === bookId);
    if (!book) throw new Error('ไม่พบข้อมูลหนังสือที่เลือก');
    if (book.status !== 'available') throw new Error('หนังสือเล่มนี้ถูกยืมไปแล้ว ไม่สามารถยืมซ้ำได้');

    book.status = 'borrowed';
    const record = {
      id: db.nextRecordId++,
      user_id: currentUser.id,
      book_id: bookId,
      borrow_date: today,
      due_date: formatDuePreview(days),
      return_date: null,
      status: 'borrowed',
      notes
    };
    db.records.push(record);
    saveStaticDb(db);
    return { message: 'ทำรายการยืมหนังสือสำเร็จ', record };
  }

  if (method === 'POST' && pathname === '/api/return') {
    const recordId = Number(body.recordId);
    const record = db.records.find((r) => r.id === recordId);
    if (!record) throw new Error('ไม่พบรายการยืมหนังสือนี้');
    if (record.user_id !== currentUser.id && currentUser.role !== 'admin') {
      throw new Error('คุณไม่มีสิทธิ์คืนรายการยืมของผู้อื่น');
    }
    if (record.status !== 'borrowed') throw new Error('รายการนี้ได้ถูกคืนหนังสือเรียบร้อยแล้ว');

    record.status = 'returned';
    record.return_date = today;
    const book = db.books.find((b) => b.id === record.book_id);
    if (book) book.status = 'available';
    saveStaticDb(db);
    return { message: 'คืนหนังสือเรียบร้อยแล้ว', record };
  }

  if (method === 'GET' && pathname === '/api/my-borrows') {
    const rows = db.records
      .filter((r) => r.user_id === currentUser.id)
      .map((r) => {
        const b = db.books.find((bk) => bk.id === r.book_id) || {};
        return { ...r, title: b.title || '', author: b.author || '', isbn: b.isbn || '', category: b.category || '' };
      })
      .sort((a, b) => (a.status === b.status ? b.id - a.id : a.status === 'borrowed' ? -1 : 1));
    return { active: rows.filter((r) => r.status === 'borrowed'), history: rows };
  }

  if (currentUser.role !== 'admin') throw new Error('ไม่มีสิทธิ์เข้าถึงส่วนของผู้ดูแลระบบ');

  if (method === 'GET' && pathname === '/api/admin/members') {
    const members = db.users
      .filter((u) => u.role === 'member')
      .map((u) => {
        const userRecs = db.records.filter((r) => r.user_id === u.id);
        return {
          id: u.id,
          username: u.username,
          full_name: u.full_name,
          email: u.email,
          phone: u.phone,
          role: u.role,
          created_at: u.created_at,
          active_borrows: userRecs.filter((r) => r.status === 'borrowed').length,
          total_borrows: userRecs.length
        };
      })
      .sort((a, b) => b.id - a.id);
    return { members };
  }

  if (method === 'POST' && pathname === '/api/admin/books') {
    const isbn = String(body.isbn || '').trim();
    const title = String(body.title || '').trim();
    const author = String(body.author || '').trim();
    const category = String(body.category || '').trim();
    if (!isbn || !title || !author || !category) throw new Error('กรุณากรอกข้อมูลหนังสือให้ครบถ้วน');
    if (db.books.some((b) => b.isbn === isbn)) throw new Error('รหัส ISBN นี้มีอยู่ในระบบแล้ว');
    const book = { id: db.nextBookId++, isbn, title, author, category, status: 'available' };
    db.books.push(book);
    saveStaticDb(db);
    return { message: 'เพิ่มรายการหนังสือสำเร็จ', book };
  }

  if (method === 'GET' && pathname === '/api/admin/borrowed') {
    const borrowed = db.records
      .filter((r) => r.status === 'borrowed')
      .map((r) => {
        const b = db.books.find((bk) => bk.id === r.book_id) || {};
        const u = db.users.find((usr) => usr.id === r.user_id) || {};
        return {
          record_id: r.id,
          borrow_date: r.borrow_date,
          due_date: r.due_date,
          notes: r.notes,
          book_id: b.id,
          isbn: b.isbn || '',
          title: b.title || '',
          author: b.author || '',
          category: b.category || '',
          user_id: u.id,
          username: u.username || '',
          full_name: u.full_name || '',
          phone: u.phone || '',
          email: u.email || '',
          is_overdue: r.due_date < today ? 1 : 0
        };
      })
      .sort((a, b) => a.due_date.localeCompare(b.due_date));
    return { borrowed };
  }

  throw new Error('ไม่พบเส้นทาง API ที่ร้องขอ');
}

async function api(url, options = {}) {
  if (USE_STATIC_ONLY) {
    return staticApi(url, options);
  }
  const config = {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  };
  const targetUrl = url.startsWith('/') ? `.${url}` : url;
  const res = await fetch(targetUrl, config);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์');
  }
  return data;
}

function formatDuePreview(days) {
  const d = new Date();
  d.setDate(d.getDate() + Number(days || 7));
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function navigate(route) {
  state.route = route;
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  const target = document.getElementById(`view-${route}`);
  if (target) target.classList.add('active');

  document.querySelectorAll('.nav-pill, .bottom-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.route === route);
  });

  if (route === 'home' || route === 'books' || route === 'borrow') {
    loadBooks();
  }
  if (route === 'return' || route === 'history') {
    loadMyBorrows();
  }
  if (route === 'admin' && state.user?.role === 'admin') {
    loadAdminData();
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderAuthState() {
  const chip = document.getElementById('userChip');
  const greeting = document.getElementById('homeGreeting');
  const quickAuth = document.getElementById('homeQuickAuth');
  const profileCard = document.getElementById('memberProfileCard');
  const authForms = document.getElementById('authFormsWrapper');
  const profileInfo = document.getElementById('memberProfileInfo');

  const borrowNotice = document.getElementById('borrowAuthNotice');
  const borrowForm = document.getElementById('borrowForm');
  const returnNotice = document.getElementById('returnAuthNotice');
  const historyNotice = document.getElementById('historyAuthNotice');
  const historyFilterBar = document.getElementById('historyFilterBar');

  const adminLoginPanel = document.getElementById('adminLoginPanel');
  const adminDashboard = document.getElementById('adminDashboard');
  const adminNameLabel = document.getElementById('adminNameLabel');

  const u = state.user;
  if (!u) {
    chip.innerHTML = `<button class="chip-btn" onclick="navigate('auth')">เข้าสู่ระบบ</button>`;
    greeting.textContent = 'ยินดีต้อนรับสู่ระบบห้องสมุด';
    quickAuth.innerHTML = `
      <button class="btn btn-secondary" onclick="navigate('auth'); switchAuthTab('login')">เข้าสู่ระบบสมาชิก</button>
      <button class="btn btn-outline" style="background:rgba(255,255,255,0.12);color:#fff;border-color:rgba(255,255,255,0.45);" onclick="navigate('auth'); switchAuthTab('register')">สมัครสมาชิก</button>
    `;

    profileCard.classList.add('hidden');
    authForms.classList.remove('hidden');

    borrowNotice.classList.remove('hidden');
    borrowForm.classList.add('hidden');
    returnNotice.classList.remove('hidden');
    historyNotice.classList.remove('hidden');
    historyFilterBar.classList.add('hidden');

    adminLoginPanel.classList.remove('hidden');
    adminDashboard.classList.add('hidden');
  } else {
    const roleLabel = u.role === 'admin' ? 'ผู้ดูแลระบบ' : 'สมาชิก';
    chip.innerHTML = `<button class="chip-btn" onclick="navigate('${u.role === 'admin' ? 'admin' : 'auth'}')">${escapeHtml(u.fullName)} (${roleLabel})</button>`;
    greeting.textContent = `สวัสดีคุณ ${u.fullName}`;
    quickAuth.innerHTML = `
      <button class="btn btn-secondary" onclick="navigate('borrow')">ยืมหนังสือทันที</button>
      <button class="btn btn-outline" style="background:rgba(255,255,255,0.12);color:#fff;border-color:rgba(255,255,255,0.45);" onclick="navigate('return')">คืนหนังสือ</button>
    `;

    profileCard.classList.remove('hidden');
    authForms.classList.add('hidden');
    profileInfo.innerHTML = `
      <div><strong>ชื่อ-นามสกุล:</strong> ${escapeHtml(u.fullName)}</div>
      <div><strong>ชื่อผู้ใช้:</strong> ${escapeHtml(u.username)}</div>
      <div><strong>อีเมล:</strong> ${escapeHtml(u.email)}</div>
      <div><strong>เบอร์โทร:</strong> ${escapeHtml(u.phone)}</div>
      <div><strong>สิทธิ์การใช้งาน:</strong> ${roleLabel}</div>
    `;

    borrowNotice.classList.add('hidden');
    borrowForm.classList.remove('hidden');
    returnNotice.classList.add('hidden');
    historyNotice.classList.add('hidden');
    historyFilterBar.classList.remove('hidden');

    if (u.role === 'admin') {
      adminLoginPanel.classList.add('hidden');
      adminDashboard.classList.remove('hidden');
      adminNameLabel.textContent = `${u.fullName} (@${u.username})`;
    } else {
      adminLoginPanel.classList.remove('hidden');
      adminDashboard.classList.add('hidden');
    }
  }
}

function renderBookCard(book, { showBorrowButton = true } = {}) {
  const isAvailable = book.status === 'available';
  const badgeHtml = isAvailable
    ? `<span class="badge badge-available">ว่าง (สามารถยืมได้)</span>`
    : `<span class="badge badge-borrowed">ถูกยืมแล้ว</span>`;

  const borrowerInfo = !isAvailable && book.due_date
    ? `<span>กำหนดคืน: ${escapeHtml(book.due_date)}</span>`
    : '';

  const actionBtn = showBorrowButton
    ? isAvailable
      ? `<button class="btn btn-primary btn-sm" onclick="quickSelectBorrow(${book.id})">ยืมหนังสือเล่มนี้</button>`
      : `<button class="btn btn-outline btn-sm" disabled>ถูกยืมแล้ว</button>`
    : '';

  return `
    <article class="item-card">
      <div class="item-top">
        <h4 class="item-title">${escapeHtml(book.title)}</h4>
        ${badgeHtml}
      </div>
      <div class="item-meta">
        <span>ผู้แต่ง: ${escapeHtml(book.author)}</span>
        <span>หมวดหมู่: ${escapeHtml(book.category)}</span>
        <span>ISBN: ${escapeHtml(book.isbn)}</span>
        ${borrowerInfo}
      </div>
      ${actionBtn ? `<div class="item-actions">${actionBtn}</div>` : ''}
    </article>
  `;
}

async function loadBooks() {
  try {
    const params = new URLSearchParams();
    if (state.bookFilter.q) params.set('q', state.bookFilter.q);
    if (state.bookFilter.status) params.set('status', state.bookFilter.status);
    if (state.bookFilter.category) params.set('category', state.bookFilter.category);

    const data = await api(`/api/books?${params.toString()}`);
    state.books = data.books;
    state.summary = data.summary;
    state.categories = data.categories;

    document.getElementById('statTotal').textContent = data.summary.total;
    document.getElementById('statAvailable').textContent = data.summary.available;
    document.getElementById('statBorrowed').textContent = data.summary.borrowed;

    // Populate category dropdown while preserving selected value
    const catSelect = document.getElementById('categoryFilter');
    const prevCat = catSelect.value;
    catSelect.innerHTML = `<option value="">ทุกหมวดหมู่</option>` +
      data.categories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    catSelect.value = prevCat;

    // Home preview (4 books)
    const homePreview = document.getElementById('homeBooksPreview');
    homePreview.innerHTML = data.books.slice(0, 4).map((b) => renderBookCard(b)).join('') ||
      `<div class="empty-state">ยังไม่มีข้อมูลหนังสือในระบบ</div>`;

    // Full catalog
    const booksList = document.getElementById('booksList');
    booksList.innerHTML = data.books.map((b) => renderBookCard(b)).join('') ||
      `<div class="empty-state">ไม่พบหนังสือที่ตรงกับเงื่อนไขการค้นหา</div>`;

    // Borrow select dropdown (always load unfiltered for borrow view)
    await refreshBorrowDropdown();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function refreshBorrowDropdown() {
  const data = await api('/api/books');
  const allBooks = data.books;
  const select = document.getElementById('borrowBookSelect');
  const currentVal = select.value;

  select.innerHTML = `<option value="">-- กรุณาเลือกหนังสือ --</option>` +
    allBooks.map((b) => {
      const label = b.status === 'available'
        ? `${b.title} (ว่าง)`
        : `${b.title} [ถูกยืมแล้ว]`;
      return `<option value="${b.id}" data-status="${b.status}">${escapeHtml(label)}</option>`;
    }).join('');

  if (currentVal && allBooks.some((b) => String(b.id) === currentVal)) {
    select.value = currentVal;
  }
  updateBorrowHint();

  const availableOnly = allBooks.filter((b) => b.status === 'available');
  document.getElementById('borrowAvailableList').innerHTML = availableOnly.length
    ? availableOnly.map((b) => renderBookCard(b)).join('')
    : `<div class="empty-state">ขณะนี้ไม่มีหนังสือว่างให้ยืม</div>`;
}

function updateBorrowHint() {
  const select = document.getElementById('borrowBookSelect');
  const hint = document.getElementById('borrowBookHint');
  const selectedOpt = select.options[select.selectedIndex];
  if (!selectedOpt || !selectedOpt.value) {
    hint.textContent = '';
    return;
  }
  if (selectedOpt.dataset.status === 'borrowed') {
    hint.textContent = '⚠️ หนังสือเล่มนี้ถูกยืมไปแล้ว ระบบจะไม่อนุญาตให้ยืมซ้ำ';
    hint.style.color = '#b91c1c';
  } else {
    hint.textContent = '✅ หนังสือเล่มนี้ว่าง สามารถทำรายการยืมได้';
    hint.style.color = '#15803d';
  }
}

function quickSelectBorrow(bookId) {
  if (!state.user) {
    showToast('กรุณาเข้าสู่ระบบสมาชิกก่อนยืมหนังสือ', 'error');
    navigate('auth');
    return;
  }
  navigate('borrow');
  setTimeout(() => {
    const select = document.getElementById('borrowBookSelect');
    select.value = String(bookId);
    updateBorrowHint();
  }, 100);
}

async function loadMyBorrows() {
  const returnList = document.getElementById('returnList');
  const historyList = document.getElementById('historyList');
  if (!state.user) {
    returnList.innerHTML = '';
    historyList.innerHTML = '';
    return;
  }

  try {
    const data = await api('/api/my-borrows');
    state.myActiveBorrows = data.active;
    state.myHistory = data.history;

    renderReturnList();
    renderHistoryList();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderReturnList() {
  const container = document.getElementById('returnList');
  if (!state.myActiveBorrows.length) {
    container.innerHTML = `<div class="empty-state">คุณไม่มีหนังสือที่ค้างส่งคืนในขณะนี้</div>`;
    return;
  }
  container.innerHTML = state.myActiveBorrows.map((r) => `
    <article class="item-card">
      <div class="item-top">
        <h4 class="item-title">${escapeHtml(r.title)}</h4>
        <span class="badge badge-borrowed">กำลังยืม</span>
      </div>
      <div class="item-meta">
        <span>ผู้แต่ง: ${escapeHtml(r.author)}</span>
        <span>วันที่ยืม: ${escapeHtml(r.borrow_date)}</span>
        <span>กำหนดคืน: ${escapeHtml(r.due_date)}</span>
        ${r.notes ? `<span>หมายเหตุ: ${escapeHtml(r.notes)}</span>` : ''}
      </div>
      <div class="item-actions">
        <button class="btn btn-primary btn-sm" onclick="handleReturn(${r.id})">ยืนยันคืนหนังสือ</button>
      </div>
    </article>
  `).join('');
}

function renderHistoryList() {
  const container = document.getElementById('historyList');
  let items = state.myHistory;
  if (state.historyFilter !== 'all') {
    items = items.filter((r) => r.status === state.historyFilter);
  }
  if (!items.length) {
    container.innerHTML = `<div class="empty-state">ยังไม่มีประวัติการยืม-คืนหนังสือ</div>`;
    return;
  }
  container.innerHTML = items.map((r) => {
    const isReturned = r.status === 'returned';
    return `
      <article class="item-card">
        <div class="item-top">
          <h4 class="item-title">${escapeHtml(r.title)}</h4>
          <span class="badge ${isReturned ? 'badge-returned' : 'badge-borrowed'}">
            ${isReturned ? 'คืนแล้ว' : 'กำลังยืม'}
          </span>
        </div>
        <div class="item-meta">
          <span>ISBN: ${escapeHtml(r.isbn)}</span>
          <span>วันที่ยืม: ${escapeHtml(r.borrow_date)}</span>
          <span>กำหนดคืน: ${escapeHtml(r.due_date)}</span>
          <span>วันที่คืน: ${r.return_date ? escapeHtml(r.return_date) : '-'}</span>
        </div>
      </article>
    `;
  }).join('');
}

async function handleReturn(recordId) {
  try {
    const res = await api('/api/return', {
      method: 'POST',
      body: JSON.stringify({ recordId })
    });
    showToast(res.message, 'success');
    await Promise.all([loadMyBorrows(), loadBooks()]);
    if (state.user?.role === 'admin') {
      loadAdminData();
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function switchAuthTab(tab) {
  const loginForm = document.getElementById('loginForm');
  const regForm = document.getElementById('registerForm');
  const btnLogin = document.getElementById('tabLoginBtn');
  const btnReg = document.getElementById('tabRegisterBtn');

  if (tab === 'login') {
    loginForm.classList.remove('hidden');
    regForm.classList.add('hidden');
    btnLogin.classList.add('active');
    btnReg.classList.remove('active');
  } else {
    loginForm.classList.add('hidden');
    regForm.classList.remove('hidden');
    btnLogin.classList.remove('active');
    btnReg.classList.add('active');
  }
}

function fillMemberDemo(username, password) {
  document.getElementById('loginUsername').value = username;
  document.getElementById('loginPassword').value = password;
}

function fillAdminDemo() {
  document.getElementById('adminUsername').value = 'admin';
  document.getElementById('adminPassword').value = 'admin1234';
}

function switchAdminTab(tab) {
  state.adminTab = tab;
  document.querySelectorAll('[data-admintab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.admintab === tab);
  });
  document.querySelectorAll('.admin-tab').forEach((el) => el.classList.add('hidden'));
  document.getElementById(`adminTab-${tab}`).classList.remove('hidden');

  if (tab === 'members' || tab === 'borrowed') {
    loadAdminData();
  }
}

async function loadAdminData() {
  if (state.user?.role !== 'admin') return;
  try {
    const [membersRes, borrowedRes] = await Promise.all([
      api('/api/admin/members'),
      api('/api/admin/borrowed')
    ]);
    state.adminMembers = membersRes.members;
    state.adminBorrowed = borrowedRes.borrowed;
    renderAdminMembers();
    renderAdminBorrowed();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderAdminMembers() {
  const q = (document.getElementById('adminMemberSearch').value || '').trim().toLowerCase();
  const list = state.adminMembers.filter((m) =>
    !q ||
    m.full_name.toLowerCase().includes(q) ||
    m.username.toLowerCase().includes(q) ||
    m.phone.toLowerCase().includes(q)
  );
  const el = document.getElementById('adminMembersList');
  if (!list.length) {
    el.innerHTML = `<div class="empty-state">ไม่พบข้อมูลสมาชิก</div>`;
    return;
  }
  el.innerHTML = list.map((m) => `
    <article class="item-card">
      <div class="item-top">
        <h4 class="item-title">${escapeHtml(m.full_name)}</h4>
        <span class="badge ${m.active_borrows > 0 ? 'badge-borrowed' : 'badge-available'}">
          กำลังยืม ${m.active_borrows || 0} เล่ม
        </span>
      </div>
      <div class="item-meta">
        <span>Username: @${escapeHtml(m.username)}</span>
        <span>อีเมล: ${escapeHtml(m.email)}</span>
        <span>โทร: ${escapeHtml(m.phone)}</span>
        <span>ยืมสะสม: ${m.total_borrows || 0} ครั้ง</span>
      </div>
    </article>
  `).join('');
}

function renderAdminBorrowed() {
  const el = document.getElementById('adminBorrowedList');
  if (!state.adminBorrowed.length) {
    el.innerHTML = `<div class="empty-state">ไม่มีรายการหนังสือที่ถูกยืมในขณะนี้</div>`;
    return;
  }
  el.innerHTML = state.adminBorrowed.map((b) => `
    <article class="item-card">
      <div class="item-top">
        <h4 class="item-title">${escapeHtml(b.title)}</h4>
        <span class="badge ${b.is_overdue ? 'badge-overdue' : 'badge-borrowed'}">
          ${b.is_overdue ? 'เกินกำหนดคืน' : 'กำลังถูกยืม'}
        </span>
      </div>
      <div class="item-meta">
        <span>ISBN: ${escapeHtml(b.isbn)}</span>
        <span>ผู้ยืม: ${escapeHtml(b.full_name)} (@${escapeHtml(b.username)})</span>
        <span>เบอร์โทร: ${escapeHtml(b.phone)}</span>
        <span>วันที่ยืม: ${escapeHtml(b.borrow_date)}</span>
        <span>กำหนดคืน: ${escapeHtml(b.due_date)}</span>
      </div>
      <div class="item-actions">
        <button class="btn btn-outline btn-sm" onclick="handleReturn(${b.record_id})">รับคืนหนังสือ</button>
      </div>
    </article>
  `).join('');
}

async function logout() {
  try {
    await api('/api/auth/logout', { method: 'POST' });
    state.user = null;
    state.myActiveBorrows = [];
    state.myHistory = [];
    renderAuthState();
    showToast('ออกจากระบบเรียบร้อยแล้ว');
    navigate('home');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function bindEvents() {
  document.querySelectorAll('.nav-pill, .bottom-item').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.route));
  });

  document.getElementById('bookSearch').addEventListener('input', (e) => {
    state.bookFilter.q = e.target.value;
    loadBooks();
  });

  document.getElementById('statusFilterChips').addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    document.querySelectorAll('#statusFilterChips .chip').forEach((c) => c.classList.remove('active'));
    btn.classList.add('active');
    state.bookFilter.status = btn.dataset.status;
    loadBooks();
  });

  document.getElementById('categoryFilter').addEventListener('change', (e) => {
    state.bookFilter.category = e.target.value;
    loadBooks();
  });

  document.getElementById('borrowBookSelect').addEventListener('change', updateBorrowHint);

  const borrowDaysEl = document.getElementById('borrowDays');
  const updateDueText = () => {
    document.getElementById('borrowDuePreview').textContent = `กำหนดวันส่งคืน: ${formatDuePreview(borrowDaysEl.value)}`;
  };
  borrowDaysEl.addEventListener('change', updateDueText);
  updateDueText();

  document.getElementById('borrowForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const bookId = Number(document.getElementById('borrowBookSelect').value);
    const days = Number(document.getElementById('borrowDays').value);
    const notes = document.getElementById('borrowNotes').value;
    try {
      const res = await api('/api/borrow', {
        method: 'POST',
        body: JSON.stringify({ bookId, days, notes })
      });
      showToast(res.message, 'success');
      document.getElementById('borrowNotes').value = '';
      await Promise.all([loadBooks(), loadMyBorrows()]);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('historyFilterBar').addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    document.querySelectorAll('#historyFilterBar .chip').forEach((c) => c.classList.remove('active'));
    btn.classList.add('active');
    state.historyFilter = btn.dataset.hfilter;
    renderHistoryList();
  });

  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('loginUsername').value;
    const password = document.getElementById('loginPassword').value;
    try {
      const res = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });
      state.user = res.user;
      renderAuthState();
      showToast(res.message, 'success');
      navigate('home');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('registerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fullName = document.getElementById('regFullName').value;
    const username = document.getElementById('regUsername').value;
    const email = document.getElementById('regEmail').value;
    const phone = document.getElementById('regPhone').value;
    const password = document.getElementById('regPassword').value;
    const confirmPassword = document.getElementById('regConfirmPassword').value;

    if (password !== confirmPassword) {
      showToast('รหัสผ่านและยืนยันรหัสผ่านไม่ตรงกัน', 'error');
      return;
    }

    try {
      const res = await api('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ fullName, username, email, phone, password })
      });
      state.user = res.user;
      e.target.reset();
      renderAuthState();
      showToast(res.message, 'success');
      navigate('home');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('adminLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('adminUsername').value;
    const password = document.getElementById('adminPassword').value;
    try {
      const res = await api('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });
      state.user = res.user;
      renderAuthState();
      showToast(res.message, 'success');
      await loadAdminData();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('adminMemberSearch').addEventListener('input', renderAdminMembers);

  document.getElementById('addBookForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const isbn = document.getElementById('bookIsbn').value;
    const title = document.getElementById('bookTitle').value;
    const author = document.getElementById('bookAuthor').value;
    const category = document.getElementById('bookCategory').value;
    try {
      const res = await api('/api/admin/books', {
        method: 'POST',
        body: JSON.stringify({ isbn, title, author, category })
      });
      showToast(res.message, 'success');
      e.target.reset();
      await loadBooks();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

async function init() {
  bindEvents();
  try {
    const me = await api('/api/me');
    state.user = me.user;
  } catch {
    state.user = null;
  }
  renderAuthState();
  await loadBooks();
  if (state.user?.role === 'admin') {
    await loadAdminData();
  }
}

window.navigate = navigate;
window.switchAuthTab = switchAuthTab;
window.fillMemberDemo = fillMemberDemo;
window.fillAdminDemo = fillAdminDemo;
window.switchAdminTab = switchAdminTab;
window.quickSelectBorrow = quickSelectBorrow;
window.handleReturn = handleReturn;
window.logout = logout;

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

init();
