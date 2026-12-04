// สลับโหมดสว่าง/มืด — ธีมถูกกำหนดที่ <html data-theme> จากสคริปต์ใน <head> ก่อนหน้าแล้ว
(function () {
  const root = document.documentElement;
  const btn = document.getElementById('themeToggle');
  if (!btn) return;

  function sync() {
    const dark = root.dataset.theme === 'dark';
    btn.setAttribute('aria-pressed', String(dark));
    btn.setAttribute('aria-label', dark ? 'เปลี่ยนเป็นโหมดสว่าง' : 'เปลี่ยนเป็นโหมดมืด');
  }

  btn.addEventListener('click', () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    try {
      localStorage.setItem('theme', next);
    } catch {
      // โหมดส่วนตัว/ปิด storage — ใช้ได้เฉพาะรอบนี้
    }
    sync();
  });

  sync();
})();
