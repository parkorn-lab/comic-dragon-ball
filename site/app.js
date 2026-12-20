const app = document.querySelector('#app');
const storageKey = 'comic-vuuf-progress-v1';
const normalize = (value) => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
const element = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((child) => child != null));
  return node;
};
const link = (text, href, className = '') => element('a', { textContent: text, href, className });
const button = (text, onclick) => element('button', { type: 'button', textContent: text, onclick });
const route = (series, chapter, page = 1, mode = 'paged') => `#${new URLSearchParams({ series, ...(chapter ? { chapter, page: String(page), mode } : {}) })}`;
const readProgress = () => { try { const data = JSON.parse(localStorage.getItem(storageKey) || '{}'); return data && typeof data === 'object' && !Array.isArray(data) ? data : {}; } catch { return {}; } };
const saveProgress = (series, chapter, page, mode) => { try { localStorage.setItem(storageKey, JSON.stringify({ ...readProgress(), [series]: { chapter, page, mode } })); } catch { /* Vẫn đọc được khi trình duyệt chặn bộ nhớ. */ } };
const fetchJson = async (url) => { const response = await fetch(url); if (!response.ok) throw new Error('Không tải được dữ liệu.'); return response.json(); };
let catalog;
let revision = 0;
let observer;
let keyHandler;

function showError(message) {
  app.replaceChildren(element('h1', { textContent: 'Chưa mở được truyện' }), element('p', { className: 'error', textContent: message }), link('Về thư viện', '#'), button('Thử lại', () => render()));
}

function showLibrary() {
  document.title = 'Comic Vuuf · Thư viện truyện';
  const grid = element('div', { className: 'grid' });
  const status = element('p', { className: 'muted' });
  const search = element('input', { type: 'search', className: 'search', placeholder: 'Tìm tên truyện, tác giả…', ariaLabel: 'Tìm truyện' });
  const filter = () => {
    const matches = catalog.series.filter((series) => normalize(`${series.title} ${series.author}`).includes(normalize(search.value)));
    status.textContent = `${matches.length} bộ truyện`;
    grid.replaceChildren(...matches.map((series) => element('article', { className: 'card' },
      element('a', { href: route(series.id) }, element('img', { className: 'cover', src: series.cover, alt: '', loading: 'lazy' }), element('h2', { textContent: series.title })),
      element('p', { textContent: series.author || 'Chưa rõ tác giả' }), element('p', { className: 'muted', textContent: `${series.chapters.length} tập/phần · ${series.pageCount.toLocaleString('vi')} trang` })
    )));
  };
  search.oninput = filter;
  const clear = button('Xóa tiến độ đọc', () => {
    try { localStorage.removeItem(storageKey); status.textContent = 'Đã xóa tiến độ đọc trên trình duyệt này.'; }
    catch { status.textContent = 'Trình duyệt không cho phép truy cập bộ nhớ.'; }
  });
  app.replaceChildren(element('h1', { textContent: 'Hôm nay đọc gì?' }), element('div', { className: 'toolbar' }, search, clear), status, grid);
  filter();
}

function showSeries(series) {
  document.title = `${series.title} · Comic Vuuf`;
  const list = element('ul', { className: 'chapters' });
  const search = element('input', { type: 'search', className: 'search', placeholder: 'Tìm tập/phần…', ariaLabel: 'Tìm tập hoặc phần' });
  const filter = () => list.replaceChildren(...series.chapters.filter((chapter) => normalize(chapter.title).includes(normalize(search.value))).map((chapter) => element('li', {}, link(`${chapter.title} · ${chapter.pageCount} trang`, route(series.id, chapter.id)))));
  search.oninput = filter;
  const previous = readProgress()[series.id];
  const resume = previous && series.chapters.some((chapter) => chapter.id === previous.chapter) ? link('Đọc tiếp', route(series.id, previous.chapter, previous.page, previous.mode), 'button') : null;
  let source;
  try { const url = new URL(series.sourceUrl); if (['https:', 'http:'].includes(url.protocol)) source = element('a', { href: url.href, textContent: 'Nguồn truyện', target: '_blank', rel: 'noopener noreferrer' }); } catch { /* Nguồn có thể chưa được ghi. */ }
  app.replaceChildren(link('← Thư viện', '#'), element('h1', { textContent: series.title }), element('p', { textContent: series.author || 'Chưa rõ tác giả' }), element('p', { textContent: series.description }), element('p', { className: 'muted', textContent: series.genres.join(' · ') }), element('p', { textContent: series.attribution }), element('div', { className: 'toolbar' }, resume, source), search, list);
  filter();
}

async function showReader(series, chapter, params, currentRevision) {
  const manifest = await fetchJson(chapter.manifest);
  if (revision !== currentRevision) return;
  const total = manifest.pages.length;
  if (!total) { showError('Tập này chưa có ảnh để đọc.'); return; }
  let page = Math.max(1, Math.min(total, Math.trunc(Number(params.get('page'))) || 1));
  const mode = params.get('mode') === 'vertical' ? 'vertical' : 'paged';
  const go = (value) => { location.hash = route(series.id, chapter.id, Math.max(1, Math.min(total, value)), mode); };
  document.title = `${chapter.title} · ${series.title}`;
  const pageSelect = element('select', { ariaLabel: 'Chọn trang', onchange: (event) => go(Number(event.target.value)) }, ...manifest.pages.map((_, index) => element('option', { value: String(index + 1), textContent: `${index + 1} / ${total}` })));
  pageSelect.value = String(page);
  const chapterSelect = element('select', { ariaLabel: 'Chọn tập hoặc phần', onchange: (event) => { location.hash = route(series.id, event.target.value, 1, mode); } }, ...series.chapters.map((item) => element('option', { value: item.id, textContent: item.title })));
  chapterSelect.value = chapter.id;
  const modes = element('select', { ariaLabel: 'Chế độ đọc', onchange: (event) => { location.hash = route(series.id, chapter.id, page, event.target.value); } }, element('option', { value: 'paged', textContent: 'Từng trang' }), element('option', { value: 'vertical', textContent: 'Cuộn dọc' }));
  modes.value = mode;
  const prev = button('← Trang trước', () => go(page - 1));
  const next = button('Trang sau →', () => go(page + 1));
  const update = (number) => {
    page = number;
    pageSelect.value = String(page);
    prev.disabled = page <= 1;
    next.disabled = page >= total;
    saveProgress(series.id, chapter.id, page, mode);
  };
  const reader = element('div', { className: 'reader' });
  if (mode === 'vertical' && 'IntersectionObserver' in window) observer = new IntersectionObserver((entries) => {
    for (const entry of entries) if (entry.isIntersecting) {
      update(Number(entry.target.dataset.page));
      history.replaceState(null, '', route(series.id, chapter.id, page, mode));
    }
  }, { rootMargin: '-10% 0px -60% 0px' });
  const imagePage = (index) => {
    const item = manifest.pages[index];
    const error = element('div', { className: 'error', hidden: true }, 'Ảnh chưa tải được. ', button('Thử lại', () => { error.hidden = true; image.src = item.src; }));
    const image = element('img', { src: item.src, alt: `${chapter.title}, trang ${index + 1}`, loading: index + 1 === page ? 'eager' : 'lazy', onerror: () => { error.hidden = false; } });
    const figure = element('figure', { className: 'page' }, image, error, element('figcaption', { textContent: `Trang ${index + 1} / ${total}` }));
    figure.dataset.page = String(index + 1);
    observer?.observe(figure);
    return figure;
  };
  let cursor = page - 1;
  const more = button('Tải thêm trang', () => appendPages());
  const appendPages = () => {
    const end = Math.min(total, cursor + 12);
    while (cursor < end) reader.append(imagePage(cursor++));
    more.hidden = cursor >= total;
  };
  if (mode === 'vertical') appendPages(); else reader.append(imagePage(page - 1));
  const chapterIndex = series.chapters.findIndex((item) => item.id === chapter.id);
  const chapterLink = (offset, text) => { const item = series.chapters[chapterIndex + offset]; return item ? link(text, route(series.id, item.id, 1, mode), 'button') : null; };
  app.replaceChildren(link(`← ${series.title}`, route(series.id)), element('h1', { textContent: chapter.title }), element('div', { className: 'toolbar' }, element('label', {}, 'Tập/phần', chapterSelect), element('label', {}, 'Trang', pageSelect), modes), element('div', { className: 'toolbar' }, prev, next, chapterLink(-1, 'Tập trước'), chapterLink(1, 'Tập sau')), reader, ...(mode === 'vertical' ? [element('div', { className: 'toolbar' }, more)] : []));
  update(page);
  keyHandler = (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(event.target.tagName) || event.target.isContentEditable) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      go(page + ((event.key === 'ArrowRight') !== (series.readingDirection === 'rtl') ? 1 : -1));
    }
  };
  window.addEventListener('keydown', keyHandler);
}

async function render() {
  const currentRevision = ++revision;
  observer?.disconnect();
  observer = null;
  if (keyHandler) window.removeEventListener('keydown', keyHandler);
  keyHandler = null;
  app.replaceChildren(element('p', { textContent: 'Đang tải…' }));
  try {
    catalog ??= await fetchJson('./catalog.json');
    if (revision !== currentRevision) return;
    const params = new URLSearchParams(location.hash.slice(1));
    if (!params.has('series')) { showLibrary(); return; }
    const series = catalog.series.find((item) => item.id === params.get('series'));
    if (!series) { showError('Không tìm thấy bộ truyện này.'); return; }
    if (!params.has('chapter')) { showSeries(series); return; }
    const chapter = series.chapters.find((item) => item.id === params.get('chapter'));
    if (!chapter) { showError('Không tìm thấy tập/phần này.'); return; }
    await showReader(series, chapter, params, currentRevision);
  } catch { if (revision === currentRevision) showError('Không tải được dữ liệu. Vui lòng kiểm tra kết nối và thử lại.'); }
}
window.addEventListener('hashchange', render);
render();
