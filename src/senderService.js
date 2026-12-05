// ---- การตรวจจับผู้ส่ง (sender) จากไฟล์ Google Drive ----
// ใช้ร่วมกันทั้ง backend และหน้าเช็คส่งงาน

// โฟลเดอร์ที่ชื่อเป็นงาน/หัวข้อ ไม่ใช่ชื่อนักเรียน
export const SENDER_FOLDER_STOPWORDS =
  /(^|\s)(final|class\s*work|homework|worksheet|test|exam|present)(\s|$)|ไฟล์|คลิป|ปัญหา|หลักฐาน/i;

// ชื่อไฟล์ทั่วไปที่ไม่ใช่ชื่อคน
export const SENDER_NAME_BLOCKLIST =
  /^(img|image|photo|pic|screenshot|screen|scan|line|vid|video|file|doc|document|work|class|homework|hw|test|exam|signup|download)$/i;

// คำนำหน้าชื่อที่ตัดออกตอนเทียบชื่อ
const NAME_PREFIX = /^(นาย|นางสาว|นาง|น\.ส\.|น\.ส|นส\.|เด็กชาย|เด็กหญิง|ด\.ช\.|ด\.ญ\.|mr\.?|ms\.?|mrs\.?|miss)\s+/i;

export function cleanSenderName(value = '') {
  return String(value).replace(/\s+/g, ' ').trim();
}

export function hasThaiText(value = '') {
  return /[\u0E00-\u0E7F]/.test(value);
}

export function isPlausiblePersonName(value) {
  const name = cleanSenderName(value);
  if (name.length < 2) return false;
  if (SENDER_NAME_BLOCKLIST.test(name)) return false;
  return hasThaiText(name) || /^[A-Za-z][A-Za-z .'-]*$/.test(name);
}

// กรณีไฟล์วางตรงในโฟลเดอร์งาน แล้วชื่อไฟล์มีรหัส/ชื่อนักเรียน เช่น "028 ศศิพัฒน์", "กุลวัฒน์ 094", "040พีรยส"
export function senderFromFilename(name) {
  const base = String(name || '').replace(/\.[^.]+$/, '').trim();
  if (!base) return null;

  if (/^\d{3}$/.test(base)) {
    return { id: base, display: `รหัส ${base}` };
  }

  const patterns = [
    { re: /^(\d{3})(?!\d)\s*(.+)$/, idGroup: 1, nameGroup: 2 },
    { re: /^(.+?)\s*(?<!\d)(\d{3})(?!\d)$/, idGroup: 2, nameGroup: 1 },
  ];

  for (const { re, idGroup, nameGroup } of patterns) {
    const match = base.match(re);
    if (!match) continue;
    const id = match[idGroup];
    const person = cleanSenderName(match[nameGroup]);
    // ชื่อที่เหลืออาจเป็นคำทั่วไป เช่น "HW 019" — ยังใช้รหัสที่ชัดเจนได้
    if (!isPlausiblePersonName(person)) {
      return { id, display: `รหัส ${id}` };
    }
    return { id, display: `${id} ${person}` };
  }
  return null;
}

// กรณีไฟล์อยู่ในโฟลเดอร์ย่อยรายคน เช่น "Class work 2 / 019 ธีรภัทร"
export function senderFromFolder(file) {
  const section = cleanSenderName(file.section || '');
  const parts = String(file.folderPath || '')
    .split(' / ')
    .map(cleanSenderName)
    .filter(Boolean);

  // ไล่จากโฟลเดอร์ในสุดขึ้นมา เผื่อมีโฟลเดอร์ย่อยของงานซ้อนอยู่ในโฟลเดอร์นักเรียน
  for (let index = parts.length - 1; index >= 1; index--) {
    const candidate = parts[index];
    if (!candidate) continue;
    if (section && candidate.toLowerCase() === section.toLowerCase()) continue;
    if (SENDER_FOLDER_STOPWORDS.test(candidate)) continue;

    const id = candidate.match(/(?<!\d)(\d{3})(?!\d)/)?.[1] || '';
    const withoutId = candidate.replace(/^\d{3}\s*/, '').trim();
    if (!withoutId && !id) continue;
    if (withoutId && /^\d+$/.test(withoutId)) continue;

    const display = withoutId ? candidate : `รหัส ${id}`;
    return { id, display, index };
  }
  return null;
}

export function getSender(file) {
  return senderFromFolder(file) || senderFromFilename(file.name) || { id: '', display: '' };
}

function escapeRegExp(value = '') {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ดึงชื่อคนส่ง (ไม่รวมรหัส) จาก display ของ sender
export function extractPersonName(sender) {
  let name = cleanSenderName(sender?.display || '');
  name = name.replace(/^รหัส\s+/, '').trim();
  const id = cleanSenderName(sender?.id || '');
  if (id) {
    const re = escapeRegExp(id);
    // รหัสอาจอยู่หน้าชื่อ ("019 ธีรภัทร") หรือท้ายชื่อ ("กุลวัฒน์ 094")
    name = name.replace(new RegExp(`^${re}(?!\\d)\\s*`, 'i'), '').trim();
    name = name.replace(new RegExp(`\\s*(?<!\\d)${re}$`, 'i'), '').trim();
  }
  return name;
}

// รหัสนักเรียน normalize เพื่อเทียบกัน (trim, ตัด leading zero สำหรับตัวเลข)
export function normalizeStudentId(value = '') {
  const trimmed = String(value).trim();
  if (/^\d+$/.test(trimmed)) return String(Number(trimmed));
  return trimmed.toLowerCase();
}

// ชื่อ normalize เพื่อเทียบกัน (NFC, ตัดคำนำหน้า, รวมช่องว่าง, lowercase)
export function normalizeNameKey(value = '') {
  let name = String(value).normalize('NFC').trim();
  name = name.replace(NAME_PREFIX, '').trim();
  return name.toLowerCase().replace(/\s+/g, ' ');
}
