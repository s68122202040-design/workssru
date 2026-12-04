// ---- Toast queue + types ----
(function () {
  const ICONS = { success: '✅', error: '⛔', warning: '⚠️', info: 'ℹ️' };
  let container = null;
  const queue = [];
  let active = false;

  function ensureContainer() {
    if (container) return container;
    container = document.createElement('div');
    container.className = 'toast-container';
    container.setAttribute('role', 'region');
    container.setAttribute('aria-label', 'การแจ้งเตือน');
    document.body.appendChild(container);
    return container;
  }

  function pump() {
    if (active || queue.length === 0) return;
    active = true;
    const { message, type, duration, title } = queue.shift();
    const c = ensureContainer();

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    toast.innerHTML = `
      <span class="toast-icon" aria-hidden="true">${ICONS[type] || ICONS.info}</span>
      <span class="toast-msg">
        ${title ? `<span class="toast-title"></span>` : ''}
        <span class="toast-text"></span>
      </span>
      <button type="button" class="toast-close" aria-label="ปิด">×</button>`;
    toast.querySelector('.toast-text').textContent = message;
    if (title) toast.querySelector('.toast-title').textContent = title;

    let removed = false;
    const remove = () => {
      if (removed) return;
      removed = true;
      toast.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(8px)';
      setTimeout(() => {
        toast.remove();
        active = false;
        pump();
      }, 200);
    };
    toast.querySelector('.toast-close').addEventListener('click', remove);

    c.appendChild(toast);
    // live region ประกาศให้ screen reader
    toast.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');

    setTimeout(remove, duration);
  }

  function showToast(message, type = 'info', opts = {}) {
    if (message == null) return;
    const duration = opts.duration ?? (type === 'error' ? 4200 : 2800);
    queue.push({ message: String(message), type, duration, title: opts.title || '' });
    pump();
  }

  window.showToast = showToast;
  window.toast = showToast;
})();
