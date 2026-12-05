import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDriveFiles, DEFAULT_FOLDER_ID } from './src/driveService.js';
import {
  buildSubmissionReport,
  loadStudentRoster,
  loadAssignmentRoster,
} from './src/submissionService.js';

const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  };
  if (res.isHead) headers['Content-Length'] = Buffer.byteLength(body);
  res.writeHead(statusCode, headers);
  res.end(res.isHead ? undefined : body);
}

async function serveStatic(res, pathname, { headOnly = false } = {}) {
  const cleanPath = pathname === '/' ? '/index.html' : pathname;
  const resolved = path.resolve(PUBLIC_DIR, '.' + cleanPath);
  const insidePublic =
    resolved === PUBLIC_DIR || resolved.startsWith(PUBLIC_DIR + path.sep);
  if (!insidePublic) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  try {
    const stat = await fs.stat(resolved);
    if (!stat.isFile()) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const content = await fs.readFile(resolved);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': content.length,
    });
    res.end(headOnly ? undefined : content);
  } catch (err) {
    if (err.code === 'ENOENT') {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    sendJson(res, 500, { error: 'Failed to read static asset' });
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const isHead = req.method === 'HEAD';
    res.isHead = isHead;
    // HEAD ต้องให้ผลเหมือน GET แต่ไม่ส่ง body กลับ
    const method = isHead ? 'GET' : req.method;
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const { pathname, searchParams } = reqUrl;

    if (pathname === '/api/health' && method === 'GET') {
      sendJson(res, 200, { ok: true, folderId: DEFAULT_FOLDER_ID });
      return;
    }

    if (pathname === '/api/files' && method === 'GET') {
      const forceRefresh = searchParams.get('refresh') === '1';
      const data = await getDriveFiles({
        folderId: DEFAULT_FOLDER_ID,
        forceRefresh,
      });
      sendJson(res, 200, data);
      return;
    }

    // ระบบเช็คส่งงาน: แต่ละคนส่งงานชิ้นไหนบ้าง (matrix คน × งานชิ้น)
    if (pathname === '/api/submissions' && method === 'GET') {
      const forceRefresh = searchParams.get('refresh') === '1';
      const data = await getDriveFiles({
        folderId: DEFAULT_FOLDER_ID,
        forceRefresh,
      });
      const [roster, assignments] = await Promise.all([loadStudentRoster(), loadAssignmentRoster()]);
      const report = buildSubmissionReport({
        files: data.files || [],
        folders: data.folders || [],
        roster,
        assignments,
        folderName: data.folderName || '',
        folderUrl: data.folderUrl || '',
        syncedAt: data.syncedAt || null,
        fromCache: Boolean(data.fromCache),
      });
      sendJson(res, 200, report);
      return;
    }

    if (method === 'GET') {
      await serveStatic(res, pathname, { headOnly: isHead });
      return;
    }

    sendJson(res, 405, { error: 'Method not allowed' });
  } catch (err) {
    console.error('Server error:', err);
    sendJson(res, 500, { error: err.message || 'Internal server error' });
  }
});

server.listen(PORT, () => {
  console.log(`ระบบตรวจงานนักเรียน พร้อมใช้งานที่ http://localhost:${PORT}`);
});

