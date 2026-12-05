// ---- ระบบเช็คส่งงาน: สร้างตารางว่าแต่ละคนส่งงานชิ้นไหนบ้าง ----
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getSender,
  extractPersonName,
  normalizeStudentId,
  normalizeNameKey,
  cleanSenderName,
} from './senderService.js';

export const ROOT_ASSIGNMENT = 'โฟลเดอร์หลัก';
// อ้างอิงจากตำแหน่งไฟล์ ไม่ใช่ cwd เพื่อให้รันจากที่ไหนก็เจอ roster เดียวกัน
// บน Vercel ใช้ process.cwd() ตามคำแนะนำของแพลตฟอร์มร่วมกับ includeFiles ใน vercel.json
const SRC_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = process.env.VERCEL ? process.cwd() : path.resolve(SRC_DIR, '..');
export const ROSTER_DIR = path.join(PROJECT_ROOT, 'roster');

function sortThai(values) {
  return values.sort((a, b) => a.localeCompare(b, 'th'));
}

async function readJsonFile(file, fallback) {
  try {
    const raw = await fs.readFile(file, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

// โหลดรายชื่อนักเรียนที่ผู้สอนกำหนด (ไม่บังคับ) จาก roster/students.json
export async function loadStudentRoster(rosterDir = ROSTER_DIR) {
  const data = await readJsonFile(path.join(rosterDir, 'students.json'), []);
  const list = Array.isArray(data) ? data : Array.isArray(data?.students) ? data.students : [];
  return list
    .filter((s) => s && typeof s === 'object')
    .map((s) => ({
      id: cleanSenderName(String(s.id ?? s.รหัส ?? s.studentId ?? s.code ?? '')),
      name: cleanSenderName(String(s.name ?? s.ชื่อ ?? s.fullName ?? '')),
    }))
    .filter((s) => s.id || s.name);
}

// โหลดรายการงานชิ้นที่ต้องส่ง (ไม่บังคับ) จาก roster/assignments.json
export async function loadAssignmentRoster(rosterDir = ROSTER_DIR) {
  const data = await readJsonFile(path.join(rosterDir, 'assignments.json'), []);
  const list = Array.isArray(data) ? data : Array.isArray(data?.assignments) ? data.assignments : [];
  return list
    .map((a) => cleanSenderName(typeof a === 'string' ? a : String(a?.name ?? a?.ชื่อ ?? a?.title ?? '')))
    .filter(Boolean);
}

function rosterKeyOfId(id) {
  const n = normalizeStudentId(id);
  return n ? `id:${n}` : '';
}

function rosterKeyOfName(name) {
  const n = normalizeNameKey(name);
  return n ? `name:${n}` : '';
}

function buildRosterIndex(roster) {
  const byId = new Map();
  const byName = new Map();
  for (const entry of roster) {
    const idKey = rosterKeyOfId(entry.id);
    const nameKey = rosterKeyOfName(entry.name);
    if (idKey && !byId.has(idKey)) byId.set(idKey, entry);
    if (nameKey && !byName.has(nameKey)) byName.set(nameKey, entry);
  }
  return { byId, byName };
}

function matchRoster(rosterIndex, id, name) {
  const idKey = rosterKeyOfId(id);
  if (idKey && rosterIndex.byId.has(idKey)) return rosterIndex.byId.get(idKey);
  const nameKey = rosterKeyOfName(name);
  if (nameKey && rosterIndex.byName.has(nameKey)) return rosterIndex.byName.get(nameKey);
  return null;
}

function fileRecord(file) {
  return {
    id: file.id || '',
    name: file.name || 'ไม่มีชื่อ',
    category: file.category || 'other',
    typeLabel: file.typeLabel || 'ไฟล์',
    modifiedText: file.modifiedText || '',
    folderPath: file.folderPath || '',
    openUrl: file.openUrl || '',
    previewUrl: file.previewUrl || '',
  };
}

// งานชิ้น = top-level section ของไฟล์ (โฟลเดอร์งานใน Google Drive)
function assignmentOf(file) {
  return cleanSenderName(file.section || '') || ROOT_ASSIGNMENT;
}

/**
 * สร้างรายงานการส่งงาน
 * @param {object} input
 * @param {Array} input.files ไฟล์จาก Google Drive (ผลลัพธ์ของ getDriveFiles)
 * @param {Array<string>} input.folders รายชื่อโฟลเดอร์งานชิ้น (section) ทั้งหมด
 * @param {Array<{id:string,name:string}>} input.roster รายชื่อนักเรียนที่กำหนดเพิ่ม
 * @param {Array<string>} input.assignments รายการงานชิ้นที่กำหนดเพิ่ม
 */
export function buildSubmissionReport({
  files = [],
  folders = [],
  roster = [],
  assignments = [],
  folderName = '',
  folderUrl = '',
  syncedAt = null,
  fromCache = false,
} = {}) {
  const rosterIndex = buildRosterIndex(roster);
  const assignmentNames = new Set();

  for (const name of folders) {
    const clean = cleanSenderName(String(name));
    if (clean) assignmentNames.add(clean);
  }
  for (const name of assignments) {
    const clean = cleanSenderName(String(name));
    if (clean) assignmentNames.add(clean);
  }

  // ค้นหาไฟล์ที่ระบุผู้ส่งไม่ได้
  const unknownSenderFiles = [];
  const scanned = [];
  for (const file of files) {
    const assignment = assignmentOf(file);
    const sender = getSender(file);
    const id = cleanSenderName(sender.id || '');
    const name = extractPersonName(sender);
    if (!id && !name) {
      // ไฟล์ที่ไม่รู้ผู้ส่งไม่เพิ่ม "งานชิ้น" ให้ผิดพลาด (เช่น ไฟล์คำอธิบายงานที่วางบนสุด)
      unknownSenderFiles.push({ ...fileRecord(file), assignment });
      continue;
    }
    scanned.push({ file: fileRecord(file), assignment, id, name });
  }

  // เพิ่มงานชิ้นจากไฟล์ที่รู้ผู้ส่ง
  for (const { assignment } of scanned) {
    assignmentNames.add(assignment);
  }

  const students = new Map(); // key -> student

  function ensureStudent(key, id, name, known) {
    if (!students.has(key)) {
      students.set(key, {
        key,
        id: id || '',
        name: name || '',
        known: Boolean(known),
        fromRoster: Boolean(known),
        submissions: new Map(), // assignment -> files[]
      });
    }
    const student = students.get(key);
    // เติมข้อมูลที่ขาดได้ภายหลัง
    if (id && !student.id) student.id = id;
    if (name && !student.name) student.name = name;
    if (known) {
      student.known = true;
      student.fromRoster = true;
    }
    return student;
  }

  // เพิ่มรายชื่อจาก roster ก่อน (เพื่อให้คนที่ยังไม่ส่งงานเลยก็ยังแสดง)
  for (const entry of roster) {
    const idKey = rosterKeyOfId(entry.id);
    const nameKey = rosterKeyOfName(entry.name);
    const key = idKey || nameKey;
    if (!key) continue;
    ensureStudent(key, entry.id, entry.name, true);
  }

  // เพิ่มไฟล์ที่สแกนเจอ
  for (const { file, assignment, id, name } of scanned) {
    const rosterEntry = matchRoster(rosterIndex, id, name);
    let key;
    if (rosterEntry) {
      key = rosterKeyOfId(rosterEntry.id) || rosterKeyOfName(rosterEntry.name);
    } else {
      key = (id ? rosterKeyOfId(id) : '') || rosterKeyOfName(name);
    }
    if (!key) continue; // กันไว้ (ไม่ควรเกิดเพราะกรองไปแล้ว)

    const student = ensureStudent(
      key,
      rosterEntry?.id || id,
      rosterEntry?.name || name,
      Boolean(rosterEntry)
    );
    if (rosterEntry) {
      if (rosterEntry.name) student.name = rosterEntry.name;
      if (rosterEntry.id) student.id = rosterEntry.id;
    }
    if (!student.submissions.has(assignment)) student.submissions.set(assignment, []);
    student.submissions.get(assignment).push(file);
  }

  const assignmentList = sortThai([...assignmentNames]);
  const totalAssignments = assignmentList.length;

  const studentList = [...students.values()].map((student) => {
    const submissions = {};
    const submittedAssignments = [];
    let totalFiles = 0;

    for (const assignment of assignmentList) {
      const list = student.submissions.get(assignment) || [];
      submissions[assignment] = list;
      totalFiles += list.length;
      if (list.length > 0) submittedAssignments.push(assignment);
    }

    const submittedCount = submittedAssignments.length;
    const missing = assignmentList.filter((a) => !student.submissions.get(a)?.length);
    let status = 'none';
    if (submittedCount > 0 && submittedCount >= totalAssignments && totalAssignments > 0) status = 'complete';
    else if (submittedCount > 0) status = 'partial';

    return {
      key: student.key,
      id: student.id,
      name: student.name || (student.id ? `รหัส ${student.id}` : 'ไม่ระบุชื่อ'),
      known: student.known,
      fromRoster: student.fromRoster,
      submittedCount,
      totalFiles,
      missing,
      missingCount: missing.length,
      status,
      submittedAssignments,
      submissions,
    };
  });

  // เรียง: คนที่ยังไม่ส่งก่อน แล้วตามชื่อ
  const STATUS_ORDER = { none: 0, partial: 1, complete: 2 };
  studentList.sort((a, b) => {
    const s = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (s !== 0) return s;
    const idCmp = normalizeStudentId(a.id).localeCompare(normalizeStudentId(b.id), 'th');
    if (idCmp !== 0) return idCmp;
    return a.name.localeCompare(b.name, 'th');
  });

  const summary = {
    studentCount: studentList.length,
    assignmentCount: totalAssignments,
    totalFiles: studentList.reduce((sum, s) => sum + s.totalFiles, 0) + unknownSenderFiles.length,
    countedFiles: studentList.reduce((sum, s) => sum + s.totalFiles, 0),
    unknownSenderFileCount: unknownSenderFiles.length,
    totalPairs: studentList.length * totalAssignments,
    submittedPairs: studentList.reduce((sum, s) => sum + s.submittedCount, 0),
    completeStudents: studentList.filter((s) => s.status === 'complete').length,
    partialStudents: studentList.filter((s) => s.status === 'partial').length,
    noneStudents: studentList.filter((s) => s.status === 'none').length,
    // สรุปรายงานชิ้น: ใครส่งชิ้นนี้บ้าง
    assignments: assignmentList.map((name) => ({
      name,
      submittedStudents: studentList.filter((s) => (s.submissions[name] || []).length > 0).length,
      totalFiles: studentList.reduce((sum, s) => sum + (s.submissions[name] || []).length, 0),
    })),
  };

  return {
    folderName,
    folderUrl,
    syncedAt,
    fromCache,
    assignments: assignmentList,
    students: studentList,
    unknownSenderFiles,
    summary,
  };
}
