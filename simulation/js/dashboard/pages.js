// ============================================================================
// Dashboard page router: Home / Security / History.
// The page markup is all in dashboard.html; this only toggles which .page is
// visible, keeps the sidebar in sync and maps old anchors (#overview,
// #controls, #camera, #history, #technical) to their new page so existing
// links — like the header Camera button — keep working.
// ============================================================================
const PAGES = {
  home: { title: 'Home', sub: 'A calm overview of the whole house.' },
  security: { title: 'Security', sub: 'Camera, faces and the real house link.' },
  history: { title: 'History', sub: 'Trends, statistics and recent events.' },
};

const ALIASES = {
  home: 'home', overview: 'home', controls: 'home',
  security: 'security', camera: 'security', remote: 'security',
  history: 'history', technical: 'history',
};

let active = null;
let onShow = null;

function show(name, anchor) {
  const page = PAGES[name] ? name : 'home';
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('is-active', p.dataset.page === page));
  document.querySelectorAll('.side-nav .nav-item').forEach(b => {
    const on = b.dataset.page === page;
    b.classList.toggle('is-active', on);
    if (on) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });

  const meta = PAGES[page];
  document.getElementById('pageTitle').textContent = meta.title;
  document.getElementById('pageSub').textContent = meta.sub;
  document.title = `${meta.title} · Smart Home`;

  // Charts only draw while their canvas is visible (clientWidth > 0), so a
  // page that was hidden needs a redraw the moment it appears.
  if (onShow) onShow();

  if (anchor) {
    requestAnimationFrame(() => {
      const target = document.getElementById(anchor);
      if (target) target.scrollIntoView({ behavior: active === null ? 'auto' : 'smooth', block: 'start' });
    });
  } else {
    window.scrollTo({ top: 0, behavior: active === null ? 'auto' : 'smooth' });
  }
  active = page;
}

function route() {
  const hash = (location.hash || '#home').slice(1);
  const page = ALIASES[hash] || 'home';
  show(page, page === hash ? null : hash);
}

export function initPages(onPageShown) {
  onShow = typeof onPageShown === 'function' ? onPageShown : null;
  document.querySelector('.side-nav')?.addEventListener('click', e => {
    const b = e.target.closest('.nav-item');
    if (!b) return;
    const page = b.dataset.page;
    if (location.hash === '#' + page) show(page);
    else location.hash = page;
  });
  window.addEventListener('hashchange', route);
  route();
}
