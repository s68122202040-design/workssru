# คลังงานนักเรียน + ระบบเช็คส่งงาน (student-work-grader)

เชื่อมต่อ Google Drive แบบสาธารณะ (หรือผ่าน `GOOGLE_API_KEY`) แสดงไฟล์งานนักเรียน
และมีระบบ **เช็คส่งงาน** ว่าแต่ละคนส่งงานชิ้นไหนบ้าง

## รัน

```bash
npm install
npm start          # http://localhost:3000
```

- หน้าคลังงาน: `/`
- หน้าเช็คส่งงาน: `/checkin.html`
- ตั้งโฟลเดอร์ Drive ด้วย `DRIVE_FOLDER_ID`, ใช้ Drive API ด้วย `GOOGLE_API_KEY`

## ระบบเช็คส่งงาน (`/checkin.html`)

สแกนไฟล์ทั้งหมดในโฟลเดอร์ Drive แล้วสร้างตาราง **คน × งานชิ้น**:

- **ผู้ส่ง** ตรวจจับจาก (1) โฟลเดอร์ย่อยรายคน เช่น `H/W 1 / 019 ธีรภัทร`, (2) ชื่อไฟล์ เช่น `040พีรยส.jpg`, `กุลวัฒน์ 094.pdf`, `028 ศศิพัฒน์.docx`
  รหัสนักเรียน = เลข 3 หลัก, เทียบชื่อคนตัดคำนำหน้า (นาย/นางสาว/...) ออก
- **งานชิ้น** = โฟลเดอร์ระดับบนสุดใน Drive (เช่น `H/W 1`, `Class work 2`, `Final`) + รายการที่เพิ่มเอง
- แสดงว่าแต่ละคนส่งชิ้นไหนบ้าง พร้อมชื่อไฟล์ทุกไฟล์และลิงก์เปิดดู,
  ชิ้นที่ยังไม่ส่ง, สถานะ ส่งครบ / ส่งบางชิ้น / ยังไม่ส่ง, สรุปรายงานชิ้น, ค้นหา/กรอง, ดาวน์โหลด CSV
- ไฟล์ที่ระบุผู้ส่งไม่ได้จะไม่ถูกนับให้ใคร แต่แสดงแยกรายการให้ตรวจสอบ

### รายชื่อนักเรียน / งานชิ้น (ไม่บังคับ)

- `roster/students.json` — `[{ "id": "019", "name": "ธีรภัทร เนียมเงิน" }]`
  คนในรายชื่อที่ยังไม่ส่งเลยก็ยังแสดงสถานะ "ยังไม่ส่ง", ชื่อจริงเติมแทน "รหัส xxx"
- `roster/assignments.json` — `["H/W 1", "H/W 2"]` เพิ่มงานชิ้นที่ยังไม่มีไฟล์
- ดู `roster/README.md` + `*.example.json`

## API

- `GET /api/files?refresh=1` — รายการไฟล์ดิบจาก Drive
- `GET /api/submissions?refresh=1` — รายงานเช็คส่งงาน `{ assignments, students, unknownSenderFiles, summary }`
  (มี Vercel serverless ที่ `api/submissions.js` ด้วย)

## โครงสร้าง

```
server.js                 server + routes
src/driveService.js       scan Google Drive + cache
src/senderService.js      ตรวจจับผู้ส่งจากโฟลเดอร์/ชื่อไฟล์
src/submissionService.js  สร้างตารางเช็คส่งงาน + โหลด roster
public/                   หน้าเว็บ (index.html, checkin.html)
roster/                   รายชื่อนักเรียน/งานชิ้น (ไม่บังคับ)
api/                      Vercel serverless
```


## Deploy บน Vercel

- โครงสร้างพร้อมแล้ว: `api/` serverless (`health`, `files`, `submissions`) + static `public/` + `vercel.json`
- `vercel.json`: `framework:null`, `outputDirectory:"public"`, `functions.api/*.js.includeFiles="roster/**"`, `maxDuration:30`
- **Env (Vercel → Settings → Environment Variables)**:
  - `DRIVE_FOLDER_ID` — ไอดีโฟลเดอร์ Google Drive (ค่าเริ่มต้นในโค้ดไว้แล้ว)
  - `GOOGLE_API_KEY` *(แนะนำ)* — ใช้ Drive API จริง (`scanViaApiKey`); ไม่ใส่จะใช้ scrape `embeddedfolderview` (ต้อง Drive เปิดสาธารณะ)
  - `ROSTER_DIR` *(ไม่บังคับ)* — เปลี่ยนโฟลเดอร์ roster; ค่าเริ่มต้น `roster/`
- โฟลเดอร์ `roster/` (`students.json`, `assignments.json`) ต้อง commit + ถูก bundle เข้าฟังก์ชัน (`includeFiles`)
- cache Drive บน Vercel เขียนลง `os.tmpdir()` (IS_VERCEL) — ไม่บังคับใช้ `data/drive-cache.json`; ทุก request ที่ไม่ cache จะสแกน Drive ใหม่, กด `?refresh=1` บังคับ
- `server.js` (server เอง) ใช้ตอน local; บน Vercel ใช้ `api/*` + static แทน
- `node >= 20`, `"type":"module"`

