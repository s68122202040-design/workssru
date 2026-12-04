const TYPE_LABELS = {
  pdf: 'PDF',
  word: 'DOC',
  gdoc: 'DOCS',
  gsheet: 'SHEET',
  gslide: 'SLIDE',
  image: 'IMG',
  text: 'TXT',
  video: 'VID',
  archive: 'ZIP',
  other: 'FILE',
};

const state = {
  files: [],
  folders: [],
  folderName: 'กำลังเชื่อมต่อ Google Drive...',
  folderUrl: 'https://drive.google.com/drive/folders/1kZXnEXIgI4vCAfKT8RimgxiHAu4BZN_9',
  syncedAt: null,
  folderFilter: 'all',
  typeFilter: 'all',
  searchQuery: '',
  activeFileId: null,
  forceDriveIframe: false,
  isRefreshing: false,
  hasAnimatedGrid: false,
};

const el = {
  folderNameText: document.getElementById('folderNameText'),
  driveFolderLink: document.getElementById('driveFolderLink'),
  lastSyncedText: document.getElementById('lastSyncedText'),
  refreshBtn: document.getElementById('refreshBtn'),
  refreshIcon: document.getElementById('refreshIcon'),

  heroTitle: document.getElementById('heroTitle'),
  heroFileCount: document.getElementById('heroFileCount'),
  heroFolderCount: document.getElementById('heroFolderCount'),
  heroUpdated: document.getElementById('heroUpdated'),

  searchInput: document.getElementById('searchInput'),
  folderFilter: document.getElementById('folderFilter'),
  typeFilter: document.getElementById('typeFilter'),

  errorBanner: document.getElementById('errorBanner'),
  errorMessage: document.getElementById('errorMessage'),
  retryBtn: document.getElementById('retryBtn'),

  resultSummary: document.getElementById('resultSummary'),
  emptyState: document.getElementById('emptyState'),
  clearFiltersBtn: document.getElementById('clearFiltersBtn'),
  fileGrid: document.getElementById('fileGrid'),

  previewModal: document.getElementById('previewModal'),
  closeModalBtn: document.getElementById('closeModalBtn'),
  modalFileName: document.getElementById('modalFileName'),
  modalTypeBadge: document.getElementById('modalTypeBadge'),
  modalSender: document.getElementById('modalSender'),
  modalFolderPath: document.getElementById('modalFolderPath'),
  prevFileBtn: document.getElementById('prevFileBtn'),
  nextFileBtn: document.getElementById('nextFileBtn'),
  openOriginalBtn: document.getElementById('openOriginalBtn'),
  previewContainer: document.getElementById('previewContainer'),
  toggleDrivePreviewBtn: document.getElementById('toggleDrivePreviewBtn'),
  previewOpenLink: document.getElementById('previewOpenLink'),

  toast: document.getElementById('toast'),
};

let toastTimer = null;

function showToast(message) {
  el.toast.textContent = message;
  el.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.classList.add('hidden');
  }, 2400);
}

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatThaiTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

// ---- ผู้ส่ง (sender) ----
// โฟลเดอร์ที่ชื่อเป็นงาน/หัวข้อ ไม่ใช่ชื่อนักเรียน
const SENDER_FOLDER_STOPWORDS =
  /(^|\s)(final|class\s*work|homework|worksheet|test|exam|present)(\s|$)|ไฟล์|คลิป|ปัญหา|หลักฐาน/i;
// ชื่อไฟล์ทั่วไปที่ไม่ใช่ชื่อคน
const SENDER_NAME_BLOCKLIST =
  /^(img|image|photo|pic|screenshot|screen|scan|line|vid|video|file|doc|document|work|class|homework|hw|test|exam|signup|download)$/i;

function cleanSenderName(value = '') {
  return String(value).replace(/\s+/g, ' ').trim();
}

function hasThaiText(value = '') {
  return /[\u0E00-\u0E7F]/.test(value);
}

function isPlausiblePersonName(value) {
  const name = cleanSenderName(value);
  if (name.length < 2) return false;
  if (SENDER_NAME_BLOCKLIST.test(name)) return false;
  return hasThaiText(name) || /^[A-Za-z][A-Za-z .'-]*$/.test(name);
}

// กรณีไฟล์วางตรงในโฟลเดอร์งาน แล้วชื่อไฟล์มีรหัส/ชื่อนักเรียน เช่น "028 ศศิพัฒน์", "กุลวัฒน์ 094"
function senderFromFilename(name) {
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
    if (!isPlausiblePersonName(person)) continue;
    return { id, display: `${id} ${person}` };
  }
  return null;
}

// กรณีไฟล์อยู่ในโฟลเดอร์ย่อยรายคน เช่น "Class work 2 / 019 ธีรภัทร"
function senderFromFolder(file) {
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

function getSender(file) {
  return senderFromFolder(file) || senderFromFilename(file.name) || { id: '', display: '' };
}

function getSenderContextPath(file, sender) {
  const parts = String(file.folderPath || '')
    .split(' / ')
    .map((part) => part.trim())
    .filter(Boolean);
  // ถ้าชื่อผู้ส่งมาจากโฟลเดอร์ ให้ตัดเฉพาะส่วนนั้นออกจาก path
  if (sender.display && Number.isInteger(sender.index) && sender.index < parts.length) {
    return parts.filter((_, i) => i !== sender.index).join(' / ');
  }
  return file.folderPath || '';
}

// ---- Filters ----
function getFilteredFiles() {
  const q = state.searchQuery.trim().toLowerCase();
  return state.files.filter((file) => {
    if (state.folderFilter !== 'all' && file.section !== state.folderFilter) {
      return false;
    }

    if (state.typeFilter !== 'all') {
      if (state.typeFilter === 'other') {
        if (['pdf', 'word', 'gdoc', 'image'].includes(file.category)) return false;
      } else if (file.category !== state.typeFilter) {
        return false;
      }
    }

    if (q) {
      const sender = getSender(file).display;
      const hay = `${file.name} ${file.folderPath} ${file.typeLabel} ${sender}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });
}

// ---- Render ----
function renderFolderOptions() {
  const current = state.folderFilter;
  const options = ['<option value="all">ทุกโฟลเดอร์</option>'];
  for (const folder of state.folders) {
    const selected = folder === current ? ' selected' : '';
    options.push(`<option value="${escapeHtml(folder)}"${selected}>${escapeHtml(folder)}</option>`);
  }
  el.folderFilter.innerHTML = options.join('');
}

function getCardThumbnail(file) {
  // ไฟล์ข้อความ/บีบอัดมักได้ภาพตัวอย่างเป็นพื้นขาวว่าง ๆ ใช้ไอคอนประเภทแทนจะอ่านง่ายกว่า
  if (file.category === 'archive' || file.category === 'text' || file.category === 'other') return '';
  return `https://drive.google.com/thumbnail?id=${encodeURIComponent(file.id)}&sz=w600`;
}

// ---- Skeleton loading ----
function skeletonCards(count = 8) {
  return Array.from({ length: count }, () => `
    <div class="file-card skeleton-card" aria-hidden="true">
      <div class="card-thumb skeleton"></div>
      <div class="card-body">
        <span class="skeleton skeleton-line" style="width:88%"></span>
        <span class="skeleton skeleton-line" style="width:62%"></span>
        <span class="skeleton skeleton-line sm" style="width:44%"></span>
      </div>
      <div class="card-footer">
        <span class="skeleton skeleton-line sm" style="width:78px"></span>
        <span class="skeleton skeleton-line sm" style="width:52px"></span>
      </div>
    </div>`).join('');
}

function showSkeletonCards(count = 8) {
  el.fileGrid.innerHTML = skeletonCards(count);
}

// ---- ชื่อย่อย/สีอักษรย่อผู้ส่ง (ให้เข้าชุดกับหน้าเช็คส่งงาน) ----
function nameInitials(name, id) {
  const clean = String(name || '')
    .replace(/^รหัส\s*/, '')
    .replace(/^\d{3}\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = clean.split(' ').filter(Boolean);
  if (parts.length === 0) return (id || '?').slice(-2);
  if (parts.length === 1) return parts[0].slice(0, 2);
  return parts[0][0] + parts[1][0];
}

function hueFromKey(key) {
  let hue = 0;
  for (const ch of String(key || '')) hue = (hue * 31 + ch.codePointAt(0)) % 360;
  return hue;
}

function fileCard(file, index = 0) {
  const sender = getSender(file);
  const contextPath = getSenderContextPath(file, sender);
  const iconText = TYPE_LABELS[file.category] || 'FILE';
  const thumb = getCardThumbnail(file);
  const hasThumb = Boolean(thumb);

  return `
    <article
      class="file-card"
      style="--i:${Math.min(index, 14)}"
      data-file-id="${escapeHtml(file.id)}"
      role="button"
      tabindex="0"
      aria-label="ดูตัวอย่าง ${escapeHtml(file.name)}"
    >
      <div class="card-thumb cat-${escapeHtml(file.category)}">
        ${
          hasThumb
            ? `<img class="card-thumb-img is-loading" src="${escapeHtml(thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" />`
            : ''
        }
        <div class="card-thumb-fallback ${hasThumb ? 'hidden' : ''}">
          <span class="file-type-icon cat-${escapeHtml(file.category)}">${escapeHtml(iconText)}</span>
          <span class="thumb-hint">ไม่มีภาพตัวอย่าง</span>
        </div>
        <span class="type-badge card-type-badge">
          <span class="type-dot cat-${escapeHtml(file.category)}" aria-hidden="true"></span>${escapeHtml(file.typeLabel)}
        </span>
      </div>

      <div class="card-body">
        <h3 class="card-title" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</h3>
        <div class="card-sender-row">
          ${
            sender.display
              ? `<span class="sender-chip" title="ผู้ส่ง: ${escapeHtml(sender.display)}">
                  <span class="sender-avatar" style="--hue:${hueFromKey(sender.id || sender.display)}" aria-hidden="true">${escapeHtml(nameInitials(sender.display, sender.id))}</span>
                  <span class="sender-text">${escapeHtml(sender.display)}</span>
                </span>`
              : `<span class="sender-empty">ไม่ระบุผู้ส่ง</span>`
          }
        </div>
        <div class="card-meta">
          <span class="card-path" title="${escapeHtml(contextPath || 'โฟลเดอร์หลัก')}">
            ${escapeHtml(contextPath || 'โฟลเดอร์หลัก')}
          </span>
          ${file.modifiedText ? `<span class="card-date">อัปเดต ${escapeHtml(file.modifiedText)}</span>` : ''}
        </div>
      </div>

      <div class="card-footer">
        <a
          class="btn btn-outline-sm open-file-btn"
          href="${escapeHtml(file.openUrl)}"
          target="_blank"
          rel="noopener noreferrer"
        >เปิดใน Drive ↗</a>
        <span class="card-preview-hint">คลิกเพื่อดูตัวอย่าง</span>
      </div>
    </article>
  `;
}

function bindThumbnailFallbacks() {
  el.fileGrid.querySelectorAll('.card-thumb-img').forEach((img) => {
    const fallback = img.parentElement.querySelector('.card-thumb-fallback');
    const showFallback = () => {
      img.remove();
      fallback?.classList.remove('hidden');
    };

    img.addEventListener('load', () => img.classList.remove('is-loading'), { once: true });
    img.addEventListener('error', showFallback, { once: true });

    if (img.complete) {
      if (img.naturalWidth === 0) {
        showFallback();
      } else {
        img.classList.remove('is-loading');
      }
    }
  });
}

function renderFileList() {
  const filtered = getFilteredFiles();
  el.resultSummary.textContent = `แสดง ${filtered.length} จากทั้งหมด ${state.files.length} ไฟล์`;

  if (filtered.length === 0) {
    el.fileGrid.innerHTML = '';
    el.emptyState.classList.remove('hidden');
    return;
  }

  el.emptyState.classList.add('hidden');

  // เล่นอนิเมชัน entrance เฉพาะครั้งแรกที่ได้ข้อมูล (ไม่กระพริบตอนค้นหา)
  const animate = !state.hasAnimatedGrid;
  if (animate) state.hasAnimatedGrid = true;

  el.fileGrid.innerHTML = filtered.map((file, i) => fileCard(file, i)).join('');
  if (animate) {
    el.fileGrid.classList.add('is-animating');
    setTimeout(() => el.fileGrid.classList.remove('is-animating'), 1000);
  }
  bindThumbnailFallbacks();
}

function renderAll() {
  el.folderNameText.textContent = state.folderName;
  el.driveFolderLink.href = state.folderUrl;
  if (el.heroTitle) el.heroTitle.textContent = state.folderName;
  if (el.heroFileCount) el.heroFileCount.textContent = `${state.files.length} ไฟล์`;
  if (el.heroFolderCount) el.heroFolderCount.textContent = `${state.folders.length} โฟลเดอร์`;
  if (el.heroUpdated) {
    el.heroUpdated.textContent = state.syncedAt ? formatThaiTime(state.syncedAt) : '—';
  }
  if (state.syncedAt) {
    el.lastSyncedText.textContent = `อัปเดตล่าสุด ${formatThaiTime(state.syncedAt)}`;
  }
  renderFileList();
}

function setRefreshing(loading) {
  state.isRefreshing = loading;
  el.refreshBtn.disabled = loading;
  el.refreshIcon.classList.toggle('spin', loading);
}

async function fetchInitialData({ refresh = false } = {}) {
  setRefreshing(true);
  el.errorBanner.classList.add('hidden');

  if (state.files.length === 0) {
    el.emptyState.classList.add('hidden');
    showSkeletonCards();
  }

  try {
    const res = await fetch(`/api/files${refresh ? '?refresh=1' : ''}`);
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'โหลดรายการไฟล์ไม่สำเร็จ');
    }

    state.files = data.files || [];
    state.folders = data.folders || [];
    state.folderName = data.folderName || 'Google Drive';
    state.folderUrl = data.folderUrl || state.folderUrl;
    state.syncedAt = data.syncedAt || new Date().toISOString();

    renderFolderOptions();
    renderAll();

    if (refresh) {
      showToast(`อัปเดตรายการไฟล์แล้ว (${state.files.length} ไฟล์)`);
    }
  } catch (err) {
    el.errorMessage.textContent = err.message;
    el.errorBanner.classList.remove('hidden');
    renderFileList();
  } finally {
    setRefreshing(false);
  }
}

// ---- Preview Modal ----
const PREVIEW_TIMEOUT_MS = 10000;
let previewTimer = null;

function clearPreviewTimer() {
  clearTimeout(previewTimer);
  previewTimer = null;
}

// ลิงก์รูปตรงของ Google (เร็วกว่าและเลี่ยง redirect ของ drive.google.com)
function directImageUrl(id) {
  return `https://lh3.googleusercontent.com/d/${encodeURIComponent(id)}=w1600`;
}

function previewLoadingHtml() {
  return `
    <div id="previewLoading" class="preview-loading">
      <div class="spinner"></div>
      <p>กำลังโหลดตัวอย่าง...</p>
    </div>
  `;
}

function hidePreviewLoading() {
  document.getElementById('previewLoading')?.remove();
}

function renderPreview(file) {
  clearPreviewTimer();
  const mode = file.previewMode;

  el.toggleDrivePreviewBtn.classList.toggle('hidden', mode !== 'image' && mode !== 'external');
  if (mode === 'image') {
    el.toggleDrivePreviewBtn.textContent = state.forceDriveIframe
      ? 'ดูรูปภาพแบบเต็ม'
      : 'ดูผ่าน Google Drive Viewer';
  } else if (mode === 'external') {
    el.toggleDrivePreviewBtn.textContent = state.forceDriveIframe
      ? 'กลับไปหน้าข้อมูลไฟล์'
      : 'ลองดูผ่าน Google Drive Viewer';
  }

  if (mode === 'external' && !state.forceDriveIframe) {
    el.previewContainer.innerHTML = `
      <div class="preview-fallback">
        <div class="file-type-icon cat-${escapeHtml(file.category)}" style="width:56px;height:56px;font-size:0.9rem;">
          ${escapeHtml(TYPE_LABELS[file.category] || 'FILE')}
        </div>
        <p style="margin:0;font-weight:600;color:var(--text);">ไฟล์ประเภท ${escapeHtml(file.typeLabel)} ไม่สามารถแสดงตัวอย่างได้โดยตรง</p>
        <p style="margin:0;font-size:0.86rem;">กดปุ่มด้านล่างเพื่อเปิดดูหรือดาวน์โหลดไฟล์ต้นฉบับจาก Google Drive</p>
        <a href="${escapeHtml(file.openUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">
          เปิดไฟล์ต้นฉบับใน Google Drive ↗
        </a>
      </div>
    `;
    return;
  }

  if (mode === 'image' && !state.forceDriveIframe) {
    const src = directImageUrl(file.id);
    el.previewContainer.innerHTML = `
      <div class="preview-image-wrap">
        <img
          id="directPreviewImg"
          src="${escapeHtml(src)}"
          alt="${escapeHtml(file.name)}"
          referrerpolicy="no-referrer"
        />
        ${previewLoadingHtml()}
      </div>
    `;

    const img = document.getElementById('directPreviewImg');
    img.addEventListener('load', hidePreviewLoading, { once: true });
    img.addEventListener('error', () => {
      // ลำดับสำรอง: รูปตรง -> thumbnail ของ Drive -> Drive Viewer (iframe)
      if (img.dataset.step !== '1' && file.thumbnailUrl && file.thumbnailUrl !== src) {
        img.dataset.step = '1';
        img.src = file.thumbnailUrl;
        return;
      }
      state.forceDriveIframe = true;
      renderPreview(file);
    });

    if (img.complete && img.naturalWidth > 0) hidePreviewLoading();
    return;
  }

  el.previewContainer.innerHTML = `
    <div class="preview-frame-wrap">
      <iframe
        id="previewFrame"
        src="${escapeHtml(file.previewUrl)}"
        title="ตัวอย่างไฟล์ ${escapeHtml(file.name)}"
        allow="autoplay; encrypted-media"
        allowfullscreen
        referrerpolicy="no-referrer"
        loading="eager"
      ></iframe>
      ${previewLoadingHtml()}
      <div id="previewHint" class="preview-hint hidden">
        <span>ตัวอย่างไม่แสดง?</span>
        <a
          href="${escapeHtml(file.openUrl)}"
          target="_blank"
          rel="noopener noreferrer"
          class="btn btn-outline-sm"
        >เปิดใน Google Drive ↗</a>
      </div>
    </div>
  `;

  const frame = document.getElementById('previewFrame');
  frame.addEventListener(
    'load',
    () => {
      hidePreviewLoading();
      clearPreviewTimer();
    },
    { once: true }
  );

  // กันกรณีเบราว์เซอร์บล็อก iframe แล้วไม่ยิง load (พบบ่อยบนมือถือ)
  previewTimer = setTimeout(() => {
    hidePreviewLoading();
    document.getElementById('previewHint')?.classList.remove('hidden');
  }, PREVIEW_TIMEOUT_MS);
}

function updateNavigation() {
  const list = getFilteredFiles();
  const idx = list.findIndex((f) => f.id === state.activeFileId);
  el.prevFileBtn.disabled = idx <= 0;
  el.nextFileBtn.disabled = idx === -1 || idx >= list.length - 1;
}

function openPreviewModal(fileId) {
  const file = state.files.find((f) => f.id === fileId);
  if (!file) return;

  state.activeFileId = fileId;
  state.forceDriveIframe = false;

  const sender = getSender(file);
  el.modalFileName.textContent = file.name;
  el.modalTypeBadge.textContent = file.typeLabel;
  el.modalSender.textContent = sender.display ? `ผู้ส่ง: ${sender.display}` : '';
  el.modalSender.classList.toggle('hidden', !sender.display);
  el.modalFolderPath.textContent =
    getSenderContextPath(file, sender) || file.folderPath || 'โฟลเดอร์หลัก';
  el.openOriginalBtn.href = file.openUrl;
  if (el.previewOpenLink) el.previewOpenLink.href = file.openUrl;

  updateNavigation();
  renderPreview(file);
  el.previewModal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closePreviewModal() {
  clearPreviewTimer();
  state.activeFileId = null;
  el.previewContainer.innerHTML = '';
  el.previewModal.classList.add('hidden');
  document.body.style.overflow = '';
}

function moveToFile(offset) {
  const list = getFilteredFiles();
  const idx = list.findIndex((f) => f.id === state.activeFileId);
  const next = list[idx + offset];
  if (next) openPreviewModal(next.id);
}

// Event Listeners
el.refreshBtn.addEventListener('click', () => fetchInitialData({ refresh: true }));
el.retryBtn.addEventListener('click', () => fetchInitialData({ refresh: true }));

el.searchInput.addEventListener('input', (e) => {
  state.searchQuery = e.target.value;
  renderFileList();
});

el.folderFilter.addEventListener('change', (e) => {
  state.folderFilter = e.target.value;
  renderFileList();
});

el.typeFilter.addEventListener('change', (e) => {
  state.typeFilter = e.target.value;
  renderFileList();
});

if (el.clearFiltersBtn) {
  el.clearFiltersBtn.addEventListener('click', () => {
    state.searchQuery = '';
    state.folderFilter = 'all';
    state.typeFilter = 'all';
    el.searchInput.value = '';
    el.folderFilter.value = 'all';
    el.typeFilter.value = 'all';
    renderFileList();
  });
}

el.fileGrid.addEventListener('click', (e) => {
  if (e.target.closest('.open-file-btn')) return;
  const card = e.target.closest('.file-card');
  if (card) openPreviewModal(card.dataset.fileId);
});

el.fileGrid.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const card = e.target.closest('.file-card');
  if (!card || e.target.closest('a, button')) return;
  e.preventDefault();
  openPreviewModal(card.dataset.fileId);
});

el.closeModalBtn.addEventListener('click', closePreviewModal);
el.previewModal.addEventListener('click', (e) => {
  if (e.target === el.previewModal) closePreviewModal();
});

document.addEventListener('keydown', (e) => {
  if (!state.activeFileId) return;
  if (e.key === 'Escape') closePreviewModal();
  if (e.key === 'ArrowLeft') moveToFile(-1);
  if (e.key === 'ArrowRight') moveToFile(1);
});

el.toggleDrivePreviewBtn.addEventListener('click', () => {
  const file = state.files.find((f) => f.id === state.activeFileId);
  if (!file) return;
  state.forceDriveIframe = !state.forceDriveIframe;
  renderPreview(file);
});

el.prevFileBtn.addEventListener('click', () => moveToFile(-1));
el.nextFileBtn.addEventListener('click', () => moveToFile(1));

// Boot
fetchInitialData({ refresh: false });
