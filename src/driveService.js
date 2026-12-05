import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSender } from './senderService.js';

export const DEFAULT_FOLDER_ID = process.env.DRIVE_FOLDER_ID || '1kZXnEXIgI4vCAfKT8RimgxiHAu4BZN_9';
const IS_VERCEL = Boolean(process.env.VERCEL);
const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = IS_VERCEL ? path.join(os.tmpdir(), 'student-work-grader') : path.join(ROOT_DIR, 'data');
const CACHE_FILE = path.join(DATA_DIR, 'drive-cache.json');
const CONCURRENCY = 16;

let memoryCache = null;
let inflightSync = null;

// แนบผู้ส่งให้ทุกไฟล์ที่จุดเดียว เพื่อให้หน้าเว็บกับหน้าเช็คส่งงานใช้ผลตรงกัน
function decorateWithSenders(data) {
  if (!data || !Array.isArray(data.files)) return data;
  return {
    ...data,
    files: data.files.map((file) => (file.sender ? file : { ...file, sender: getSender(file) })),
  };
}

function decodeHtmlEntities(str = '') {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .trim();
}

export function classifyFile(name = '', mimeType = '') {
  const lowerName = name.toLowerCase();
  const lowerMime = mimeType.toLowerCase();

  if (lowerMime === 'application/vnd.google-apps.document') {
    return { category: 'gdoc', typeLabel: 'Google Docs', previewMode: 'iframe' };
  }
  if (lowerMime === 'application/vnd.google-apps.spreadsheet') {
    return { category: 'gsheet', typeLabel: 'Google Sheets', previewMode: 'iframe' };
  }
  if (lowerMime === 'application/vnd.google-apps.presentation') {
    return { category: 'gslide', typeLabel: 'Google Slides', previewMode: 'iframe' };
  }
  if (lowerMime === 'application/pdf' || lowerName.endsWith('.pdf')) {
    return { category: 'pdf', typeLabel: 'PDF', previewMode: 'iframe' };
  }
  if (
    lowerMime.includes('wordprocessingml') ||
    lowerMime.includes('msword') ||
    lowerName.endsWith('.docx') ||
    lowerName.endsWith('.doc')
  ) {
    return { category: 'word', typeLabel: 'Word', previewMode: 'iframe' };
  }
  if (
    lowerMime.startsWith('image/') ||
    /\.(jpg|jpeg|png|gif|webp|bmp|svg|heif|heic)$/i.test(lowerName)
  ) {
    const isWebNative =
      ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml'].includes(lowerMime) ||
      /\.(jpg|jpeg|png|gif|webp|svg)$/i.test(lowerName);
    return {
      category: 'image',
      typeLabel: 'รูปภาพ',
      previewMode: isWebNative ? 'image' : 'iframe',
    };
  }
  if (lowerMime.startsWith('text/plain') || /\.(txt|md|csv|json|html|css|js)$/i.test(lowerName)) {
    return { category: 'text', typeLabel: 'ข้อความ', previewMode: 'iframe' };
  }
  if (lowerMime.startsWith('video/') || /\.(mp4|mov|mkv|webm|avi)$/i.test(lowerName)) {
    return { category: 'video', typeLabel: 'วิดีโอ', previewMode: 'iframe' };
  }
  if (
    lowerMime.includes('zip') ||
    lowerMime.includes('rar') ||
    lowerMime.includes('7z') ||
    /\.(zip|rar|7z|tar|gz)$/i.test(lowerName)
  ) {
    return { category: 'archive', typeLabel: 'ไฟล์บีบอัด', previewMode: 'external' };
  }
  return { category: 'other', typeLabel: 'ไฟล์อื่นๆ', previewMode: 'iframe' };
}

function buildUrls(id, mimeType, href, thumbRaw) {
  const isGoogleDoc = mimeType === 'application/vnd.google-apps.document';
  const isGoogleSheet = mimeType === 'application/vnd.google-apps.spreadsheet';
  const isGoogleSlide = mimeType === 'application/vnd.google-apps.presentation';

  let openUrl = href || `https://drive.google.com/file/d/${id}/view`;
  let previewUrl = `https://drive.google.com/file/d/${id}/preview`;

  if (isGoogleDoc) {
    openUrl = href || `https://docs.google.com/document/d/${id}/view`;
    previewUrl = `https://docs.google.com/document/d/${id}/preview`;
  } else if (isGoogleSheet) {
    openUrl = href || `https://docs.google.com/spreadsheets/d/${id}/view`;
    previewUrl = `https://docs.google.com/spreadsheets/d/${id}/preview`;
  } else if (isGoogleSlide) {
    openUrl = href || `https://docs.google.com/presentation/d/${id}/view`;
    previewUrl = `https://docs.google.com/presentation/d/${id}/preview`;
  }

  let thumbnailUrl = '';
  if (mimeType.startsWith('image/')) {
    thumbnailUrl = `https://drive.google.com/thumbnail?id=${id}&sz=w1600`;
  } else if (thumbRaw) {
    thumbnailUrl = thumbRaw.replace(/=s\d+$/, '=s800');
  }

  return { openUrl, previewUrl, thumbnailUrl };
}

async function fetchEmbeddedFolder(folderId) {
  const url = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      'Accept-Language': 'th,en;q=0.9',
    },
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    throw new Error(`ไม่สามารถเข้าถึงโฟลเดอร์ Google Drive (${res.status})`);
  }

  const html = await res.text();
  if (html.includes('ServiceLogin') && !html.includes('flip-entry')) {
    throw new Error('โฟลเดอร์ Google Drive นี้ไม่ได้เปิดสาธารณะ (ต้องตั้งค่าเป็น "ทุกคนที่มีลิงก์สามารถดูได้")');
  }

  const rawTitle = html.match(/<title>([\s\S]*?)<\/title>/)?.[1] || 'Google Drive';
  const title = decodeHtmlEntities(rawTitle);

  const entries = [];
  const blocks = html.split('<div class="flip-entry"').slice(1);
  for (const block of blocks) {
    const id = block.match(/id="entry-([^"]+)"/)?.[1];
    if (!id) continue;

    const href = decodeHtmlEntities(block.match(/<a href="([^"]+)"/)?.[1] || '');
    const isFolder = block.includes('aria-label="Folder"') || href.includes('/drive/folders/');
    const mimeMatch = block.match(/drive-thirdparty\.googleusercontent\.com\/\d+\/type\/([^"]+)/);
    const mimeType = isFolder ? 'application/vnd.google-apps.folder' : (mimeMatch?.[1] || 'application/octet-stream');
    const name = decodeHtmlEntities(block.match(/<div class="flip-entry-title">([\s\S]*?)<\/div>/)?.[1] || 'ไม่มีชื่อ');
    const modifiedText = decodeHtmlEntities(block.match(/<div class="flip-entry-last-modified"><div>([\s\S]*?)<\/div>/)?.[1] || '');
    const thumbRaw = decodeHtmlEntities(block.match(/<div class="flip-entry-thumb"><img src="([^"]+)"/)?.[1] || '');

    entries.push({
      id,
      name,
      isFolder,
      mimeType,
      modifiedText,
      href,
      thumbRaw,
    });
  }

  return { title, entries };
}

async function scanViaApiKey(rootFolderId, apiKey) {
  const metaUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(rootFolderId)}?fields=id,name&key=${encodeURIComponent(apiKey)}`;
  const metaRes = await fetch(metaUrl, { signal: AbortSignal.timeout(8000) });
  if (!metaRes.ok) {
    throw new Error(`Google Drive API error (${metaRes.status})`);
  }
  const rootMeta = await metaRes.json();

  async function listChildren(folderId) {
    const items = [];
    let pageToken = '';
    do {
      const q = `'${folderId}' in parents and trashed = false`;
      const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=nextPageToken,files(id,name,mimeType,modifiedTime,webViewLink)&pageSize=200&key=${encodeURIComponent(apiKey)}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`Drive API folder ${folderId} (${res.status})`);
      const data = await res.json();
      items.push(...(data.files || []));
      pageToken = data.nextPageToken || '';
    } while (pageToken);
    return items;
  }

  const visited = new Set([rootFolderId]);
  const rootItems = await listChildren(rootFolderId);
  const files = [];
  const topSections = new Set();
  const queue = [];

  function addFile(item, section, folderPath) {
    const classified = classifyFile(item.name, item.mimeType);
    const urls = buildUrls(item.id, item.mimeType, item.webViewLink, '');
    const modifiedText = item.modifiedTime
      ? new Date(item.modifiedTime).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })
      : '';
    files.push({
      id: item.id,
      name: item.name,
      mimeType: item.mimeType,
      category: classified.category,
      typeLabel: classified.typeLabel,
      previewMode: classified.previewMode,
      modifiedText,
      section,
      folderPath,
      ...urls,
    });
  }

  for (const item of rootItems) {
    if (item.mimeType === 'application/vnd.google-apps.folder') {
      topSections.add(item.name);
      if (!visited.has(item.id)) {
        visited.add(item.id);
        queue.push({ folderId: item.id, section: item.name, pathParts: [item.name] });
      }
    } else {
      addFile(item, 'โฟลเดอร์หลัก', rootMeta.name);
    }
  }

  let cursor = 0;
  async function worker() {
    while (cursor < queue.length) {
      const task = queue[cursor++];
      let children;
      try {
        children = await listChildren(task.folderId);
      } catch (err) {
        // โฟลเดอร์ย่อยตัวเดียวพังไม่ควรทำให้ทั้งรอบสแกนล้ม
        console.warn(`Failed scanning subfolder ${task.folderId}:`, err.message);
        continue;
      }
      for (const item of children) {
        if (item.mimeType === 'application/vnd.google-apps.folder') {
          if (!visited.has(item.id)) {
            visited.add(item.id);
            queue.push({
              folderId: item.id,
              section: task.section,
              pathParts: [...task.pathParts, item.name],
            });
          }
        } else {
          addFile(item, task.section, task.pathParts.join(' / '));
        }
      }
    }
  }

  const workers = Array.from({ length: Math.min(CONCURRENCY, Math.max(1, queue.length)) }, () => worker());
  await Promise.all(workers);

  files.sort((a, b) => {
    const secCmp = a.section.localeCompare(b.section, 'th');
    if (secCmp !== 0) return secCmp;
    const pathCmp = a.folderPath.localeCompare(b.folderPath, 'th');
    if (pathCmp !== 0) return pathCmp;
    return a.name.localeCompare(b.name, 'th');
  });

  return {
    folderId: rootFolderId,
    folderName: rootMeta.name,
    folderUrl: `https://drive.google.com/drive/folders/${rootFolderId}`,
    syncedAt: new Date().toISOString(),
    folderCount: visited.size,
    files,
    folders: Array.from(topSections).sort((a, b) => a.localeCompare(b, 'th')),
  };
}

async function scanViaEmbeddedView(rootFolderId) {
  const visited = new Set([rootFolderId]);
  const rootData = await fetchEmbeddedFolder(rootFolderId);

  const files = [];
  const topSections = new Set();
  const queue = [];

  for (const entry of rootData.entries) {
    if (entry.isFolder) {
      topSections.add(entry.name);
      if (!visited.has(entry.id)) {
        visited.add(entry.id);
        queue.push({
          folderId: entry.id,
          section: entry.name,
          pathParts: [entry.name],
        });
      }
    } else {
      const classified = classifyFile(entry.name, entry.mimeType);
      const urls = buildUrls(entry.id, entry.mimeType, entry.href, entry.thumbRaw);
      files.push({
        id: entry.id,
        name: entry.name,
        mimeType: entry.mimeType,
        category: classified.category,
        typeLabel: classified.typeLabel,
        previewMode: classified.previewMode,
        modifiedText: entry.modifiedText,
        section: 'โฟลเดอร์หลัก',
        folderPath: rootData.title,
        ...urls,
      });
    }
  }

  let cursor = 0;
  async function worker() {
    while (cursor < queue.length) {
      const task = queue[cursor++];
      try {
        const folderData = await fetchEmbeddedFolder(task.folderId);
        for (const entry of folderData.entries) {
          if (entry.isFolder) {
            if (!visited.has(entry.id)) {
              visited.add(entry.id);
              queue.push({
                folderId: entry.id,
                section: task.section,
                pathParts: [...task.pathParts, entry.name],
              });
            }
          } else {
            const classified = classifyFile(entry.name, entry.mimeType);
            const urls = buildUrls(entry.id, entry.mimeType, entry.href, entry.thumbRaw);
            files.push({
              id: entry.id,
              name: entry.name,
              mimeType: entry.mimeType,
              category: classified.category,
              typeLabel: classified.typeLabel,
              previewMode: classified.previewMode,
              modifiedText: entry.modifiedText,
              section: task.section,
              folderPath: task.pathParts.join(' / '),
              ...urls,
            });
          }
        }
      } catch (err) {
        console.warn(`Failed scanning subfolder ${task.folderId}:`, err.message);
      }
    }
  }

  const workers = Array.from({ length: Math.min(CONCURRENCY, Math.max(1, queue.length)) }, () => worker());
  await Promise.all(workers);

  files.sort((a, b) => {
    const secCmp = a.section.localeCompare(b.section, 'th');
    if (secCmp !== 0) return secCmp;
    const pathCmp = a.folderPath.localeCompare(b.folderPath, 'th');
    if (pathCmp !== 0) return pathCmp;
    return a.name.localeCompare(b.name, 'th');
  });

  const folders = Array.from(topSections).sort((a, b) => a.localeCompare(b, 'th'));

  return {
    folderId: rootFolderId,
    folderName: rootData.title,
    folderUrl: `https://drive.google.com/drive/folders/${rootFolderId}`,
    syncedAt: new Date().toISOString(),
    folderCount: visited.size,
    files,
    folders,
  };
}

async function readDiskCache(folderId) {
  try {
    const raw = await fs.readFile(CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && parsed.folderId === folderId && Array.isArray(parsed.files)) {
      return parsed;
    }
  } catch {
    // Ignore missing or corrupt cache
  }
  return null;
}

async function writeDiskCache(payload) {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = CACHE_FILE + '.tmp';
    await fs.writeFile(tmp, JSON.stringify(payload, null, 2), 'utf8');
    await fs.rename(tmp, CACHE_FILE);
  } catch (err) {
    console.warn('Could not write drive cache:', err.message);
  }
}

export async function getDriveFiles({ folderId = DEFAULT_FOLDER_ID, forceRefresh = false } = {}) {
  if (!forceRefresh) {
    if (memoryCache && memoryCache.folderId === folderId) {
      return decorateWithSenders({ ...memoryCache, fromCache: true });
    }
    const diskCache = await readDiskCache(folderId);
    if (diskCache) {
      memoryCache = diskCache;
      return decorateWithSenders({ ...diskCache, fromCache: true });
    }
  }

  if (inflightSync) {
    const result = await inflightSync;
    return decorateWithSenders({ ...result, fromCache: false });
  }

  const apiKey = (process.env.GOOGLE_API_KEY || '').trim();
  const scanner = apiKey
    ? () =>
        scanViaApiKey(folderId, apiKey).catch((err) => {
          // คีย์ผิด/โควตาหมด ไม่ควรทำให้ทั้งหน้าเว็บล่ม — ลองวิธีอ่านแบบสาธารณะแทน
          console.warn('Drive API scan failed, falling back to embedded view:', err.message);
          return scanViaEmbeddedView(folderId);
        })
    : () => scanViaEmbeddedView(folderId);

  inflightSync = scanner()
    .then(async (data) => {
      memoryCache = data;
      await writeDiskCache(data);
      return data;
    })
    .finally(() => {
      inflightSync = null;
    });

  const data = await inflightSync;
  return decorateWithSenders({ ...data, fromCache: false });
}
