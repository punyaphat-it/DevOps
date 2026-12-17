# เอกสารประกอบระบบยืม-คืนหนังสือห้องสมุด (Smart Library Web App)

## 1. โครงสร้างระบบและเครื่องมือที่ใช้ (ข้อ 2.2.1 – 2.2.2)
- **Backend / API:** Node.js (`node:http`, `node:crypto`)
- **Database:** SQLite (`node:sqlite` / `schema.sql` / `data/library.db`) ประกอบด้วย 3 ตารางหลักที่เชื่อมโยงด้วย Foreign Key:
  1. `users` — เก็บข้อมูลสมาชิกและผู้ดูแลระบบ (`role`: `'member'` | `'admin'`)
  2. `books` — เก็บข้อมูลหนังสือและสถานะ (`status`: `'available'` | `'borrowed'`)
  3. `borrow_records` — เก็บประวัติการยืม-คืนหนังสือ (`user_id`, `book_id`, `borrow_date`, `due_date`, `return_date`, `status`)
- **Frontend:** Responsive Mobile-First Web Application (`public/index.html`, `public/styles.css`, `public/app.js`) รองรับทั้งหน้าจอมือถือ (พร้อม Bottom Navigation Bar) และหน้าจอเดสก์ท็อป

---

## 2. สรุปการพัฒนาหน้าจอและฟังก์ชันตามหัวข้อ 2.2

| หัวข้อ | รายละเอียดฟังก์ชัน | ตำแหน่งในระบบ |
|---|---|---|
| 2.2.1 | สร้างโปรแกรมด้วยเครื่องมือและ Framework ที่เหมาะสม | `server.js`, `db.js`, `public/*` |
| 2.2.2 | เชื่อมต่อฐานข้อมูลและตารางข้อมูลจากข้อ 2.1 | `schema.sql`, `db.js` (`createDatabase`) |
| 2.2.3 | หน้าจอหลัก (Home Page) แสดงสถิติและเมนูด่วน | `#view-home` ใน `public/index.html` |
| 2.2.4 | การสมัครสมาชิก (Register) | `#registerForm` / `POST /api/auth/register` |
| 2.2.5 | การเข้าสู่ระบบของสมาชิก (Member Login) | `#loginForm` / `POST /api/auth/login` |
| 2.2.6 | แสดงรายการหนังสือทั้งหมดจากฐานข้อมูล | `#view-books` / `GET /api/books` |
| 2.2.7 | แสดงสถานะของหนังสือ (`ว่าง (สามารถยืมได้)` / `ถูกยืมแล้ว`) | `renderBookCard()` ใน `public/app.js` |
| 2.2.8 | หน้าจอการยืมหนังสือ | `#view-borrow` / `POST /api/borrow` |
| 2.2.9 | หน้าจอการคืนหนังสือ | `#view-return` / `POST /api/return` |
| 2.2.10 | หน้าจอประวัติการยืม-คืนหนังสือ | `#view-history` / `GET /api/my-borrows` |
| 2.2.11 | การเข้าสู่ระบบของผู้ดูแลระบบ (Admin Login) | `#adminLoginForm` / `POST /api/admin/login` |
| 2.2.12 | แสดงข้อมูลสมาชิก (Admin) | `#adminTab-members` / `GET /api/admin/members` |
| 2.2.13 | เพิ่มรายการหนังสือ (Admin) | `#addBookForm` / `POST /api/admin/books` |
| 2.2.14 | แสดงรายการหนังสือที่ถูกยืม (Admin) | `#adminTab-borrowed` / `GET /api/admin/borrowed` |

---

## 3. การตรวจสอบและการป้องกันข้อผิดพลาดของโปรแกรม (ข้อ 2.3 และ 2.4)

### 3.1 การรันทดสอบบนอุปกรณ์เคลื่อนที่ / Browser Mobile Emulator (ข้อ 2.3.1)
1. เปิด Terminal ในโฟลเดอร์ `library-web-app` แล้วรันคำสั่ง:
   ```bash
   npm start
   ```
2. เปิดเบราว์เซอร์ไปที่ `http://localhost:3000`
3. กด `F12` เปิด DevTools แล้วเลือก **Toggle Device Toolbar (`Ctrl+Shift+M`)** เพื่อจำลองหน้าจอมือถือ (เช่น iPhone / Android) หรือเข้าผ่าน IP ของเครื่องในเครือข่ายเดียวกันบนมือถือจริง

### 3.2 การตรวจสอบฟังก์ชันหลักและข้อผิดพลาดที่ต้องทดสอบ (ข้อ 2.3.2 – 2.3.3 & 2.4)

| ลำดับ | ประเภทข้อผิดพลาด | กรณีทดสอบ / สาเหตุที่อาจเกิดขึ้น | แนวทางแก้ไขและการป้องกันในระบบ (2.4.1 – 2.4.2) |
|---|---|---|---|
| 1 | **Compile-time / Syntax Error** | การเขียนไวยากรณ์ JavaScript/SQL ผิดพลาด (เช่น วงเล็บไม่ครบ หรือชื่อคอลัมน์ใน SQL ไม่ตรงกับ `schema.sql`) | ใช้ Schema กลางจาก `schema.sql` และตรวจสอบไวยากรณ์ด้วย `node --check` รวมถึงชุดทดสอบอัตโนมัติ `npm test` |
| 2 | **Runtime Error** | การกรอกข้อมูลไม่ครบถ้วน, ส่ง JSON ไม่ถูกต้อง, หรือไม่ได้เข้าสู่ระบบแล้วเรียก API ที่มีสิทธิ์เฉพาะ | ตรวจสอบ Input ด้วย `requireText()` ใน `server.js`, ดักจับข้อผิดพลาดผ่าน `AppError` ส่ง HTTP Status ที่เหมาะสม (`400`, `401`, `403`, `409`) และแสดงข้อความแจ้งเตือนภาษาไทยบน UI |
| 3 | **Logic Error** | 1) สมาชิกกดยืมหนังสือที่ถูกยืมไปแล้วพร้อมกัน (Race Condition)<br>2) คืนหนังสือซ้ำรายการเดิม<br>3) สมาชิกทั่วไปเข้าถึงหน้า/API ของผู้ดูแลระบบ | 1) ใช้ SQLite Transaction (`BEGIN IMMEDIATE`) ใน `withTransaction()` ตรวจสอบ `book.status === 'available'` ก่อนอัปเดตสถานะ<br>2) ตรวจสอบ `record.status === 'borrowed'` ก่อนคืนหนังสือ<br>3) ใช้ `requireAuth(req, 'admin')` ตรวจสิทธิ์ทุกเส้นทางของแอดมิน |

### 3.3 การทดสอบซ้ำอัตโนมัติ (ข้อ 2.4.3)
รันคำสั่ง:
```bash
npm test
```
สคริปต์ `tests/test_app.js` จะจำลองการทำงานครบทุกฟังก์ชันตั้งแต่การสมัครสมาชิก, กรอกข้อมูลไม่ครบ, เข้าสู่ระบบ, ยืมหนังสือ, ยืมซ้ำเล่มที่ถูกยืมแล้ว, คืนหนังสือ, ดูประวัติ, เข้าสู่ระบบแอดมิน, ดูข้อมูลสมาชิก, เพิ่มหนังสือ และดูรายการหนังสือที่ถูกยืม
