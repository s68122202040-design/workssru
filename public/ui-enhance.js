// ---- Micro-interactions + a11y + accent + back-to-top + keyboard ----
(function () {
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Ripple (11) ----------
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn');
    if (!btn || btn.disabled || reduceMotion()) return;
    const rect = btn.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    const ripple = document.createElement('span');
    ripple.className = 'ripple';
    ripple.style.width = ripple.style.height = size + 'px';
    ripple.style.left = (e.clientX - rect.left - size / 2) + 'px';
    ripple.style.top = (e.clientY - rect.top - size / 2) + 'px';
    btn.appendChild(ripple);
    setTimeout(() => ripple.remove(), 600);
  });

  // ---------- animated number count-up (11) ----------
  window.animateNumber = function animateNumber(el, to, { duration = 600, suffix = '' } = {}) {
    if (!el) return;
    const target = Number(to) || 0;
    if (reduceMotion()) { el.textContent = target + suffix; return; }
    const start = performance.now();
    const from = 0;
    function frame(now) {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(from + (target - from) * eased) + suffix;
      if (p < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  };

  // ---------- confetti (11) ----------
  window.confetti = function confetti({ count = 90 } = {}) {
    if (reduceMotion()) return;
    const colors = ['#2563eb', '#0ea5e9', '#1d4ed8', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#ffffff'];
    for (let i = 0; i < count; i++) {
      const piece = document.createElement('div');
      piece.className = 'confetti-piece';
      piece.style.left = Math.random() * 100 + 'vw';
      piece.style.background = colors[i % colors.length];
      piece.style.animationDuration = (1.6 + Math.random() * 1.4) + 's';
      piece.style.animationDelay = (Math.random() * 0.25) + 's';
      piece.style.transform = `rotate(${Math.random() * 360}deg)`;
      document.body.appendChild(piece);
      setTimeout(() => piece.remove(), 3400);
    }
  };

  // ---------- Back to top (8) ----------
  function initBackToTop() {
    const btn = document.createElement('button');
    btn.className = 'back-to-top';
    btn.type = 'button';
    btn.setAttribute('aria-label', 'กลับขึ้นบนสุด');
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"/></svg>';
    btn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' }));
    document.body.appendChild(btn);
    const onScroll = () => btn.classList.toggle('visible', window.scrollY > 320);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  // ---------- Keyboard shortcuts (13) ----------
  function isTyping(e) {
    const t = e.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  }
  function initKeyboard() {
    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTyping(e)) return;
      if (document.querySelector('.modal-backdrop:not(.hidden)')) return; // ปล่อยให้ modal จัดการ
      if (e.key === '/') {
        const input = document.getElementById('searchInput');
        if (input) { e.preventDefault(); input.focus(); }
      } else if (e.key === 'r' || e.key === 'R') {
        const btn = document.getElementById('refreshBtn');
        if (btn) { e.preventDefault(); btn.click(); }
      } else if (e.key === '?') {
        window.showToast?.('ปุ่มลัด: / ค้นหา · r รีเฟรช · g หน้าหลัก · c เช็คส่งงาน · Esc ปิด', 'info', { duration: 4200 });
      } else if (e.key === 'g') {
        location.href = '/';
      } else if (e.key === 'c') {
        location.href = '/checkin.html';
      }
    });
  }

  // ---------- Focus trap (13) ----------
  window.trapFocus = function trapFocus(container) {
    if (!container) return () => {};
    const SEL = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    function focusables() { return [...container.querySelectorAll(SEL)].filter((el) => el.offsetParent !== null); }
    function onKey(e) {
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (items.length === 0) { e.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    container.addEventListener('keydown', onKey);
    // focus เข้าไปใน container
    const items = focusables();
    (items[0] || container).focus?.();
    return () => container.removeEventListener('keydown', onKey);
  };

  // ---------- Accent theme (14) ----------
  const ACCENTS = ['blue', 'teal', 'green', 'rose', 'amber', 'slate'];
  const ACCENT_COLORS = { blue: '#2563eb', teal: '#0d9488', green: '#16a34a', rose: '#e11d48', amber: '#d97706', slate: '#475569' };
  function applyAccent(name) {
    if (!ACCENTS.includes(name)) name = 'blue';
    document.documentElement.setAttribute('data-accent', name);
    localStorage.setItem('accent', name);
    document.querySelectorAll('.accent-swatch').forEach((b) => b.setAttribute('aria-pressed', b.dataset.accent === name ? 'true' : 'false'));
  }
  function initAccentPicker() {
    const saved = localStorage.getItem('accent') || 'blue';
    applyAccent(saved);
    document.querySelectorAll('.accent-swatch').forEach((btn) => {
      btn.addEventListener('click', () => applyAccent(btn.dataset.accent));
    });
  }
  window.applyAccent = applyAccent;
  window.ACCENTS = ACCENTS;
  window.ACCENT_COLORS = ACCENT_COLORS;

  function ready(fn) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn); else fn(); }
  ready(() => { initBackToTop(); initKeyboard(); initAccentPicker(); });
})();
