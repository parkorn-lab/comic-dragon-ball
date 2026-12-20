import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, cp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mediaBaseFromEnv } from '../scripts/build.mjs';

const source = fileURLToPath(new URL('../', import.meta.url));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1cAAAAASUVORK5CYII=', 'base64');
async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'comic-pages-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'scripts'));
  await cp(path.join(source, 'scripts/build.mjs'), path.join(root, 'scripts/build.mjs'));
  await cp(path.join(source, 'site'), path.join(root, 'site'), { recursive: true });
  const content = path.join(root, 'content');
  await mkdir(content);
  const put = async (name, value) => {
    const file = path.join(content, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value));
  };
  const { buildSite } = await import(pathToFileURL(path.join(root, 'scripts/build.mjs')).href);
  const build = (options = {}) => buildSite({ contentRoot: content, mediaBase: './_media/', ...options });
  const output = path.join(root, 'dist');
  const json = async (name) => JSON.parse(await readFile(path.join(output, name), 'utf8'));
  const validSeries = async () => { await put('sample/series.json', { title: 'Dữ liệu mẫu kiểm thử' }); await put('sample/tap-1/001.png', png); };
  const previousBuild = async () => { await mkdir(output, { recursive: true }); await writeFile(path.join(output, 'previous.txt'), 'bản trước'); };
  const preserved = async () => assert.equal(await readFile(path.join(output, 'previous.txt'), 'utf8'), 'bản trước');
  return { root, content, put, build, output, json, validSeries, previousBuild, preserved };
}

test('catalog.json hiện có: tên Unicode, chương lẻ, genres và thứ tự ảnh', async (t) => {
  const f = await fixture(t);
  const id = 'truyện mẫu';
  await f.put(`${id}/catalog.json`, '\uFEFF' + JSON.stringify({
    title: 'Truyện mẫu kiểm thử', author: 'Tác giả mẫu', canonical: 'https://example.com/mau',
    genres: ['Phiêu lưu', { name: 'Hài', slug: 'hai' }, {}, null],
    chapters: [{ id: 'chapter-1-10', title: 'Phần 1.1', sortKey: 1.1 }, { id: 'chapter-1-2', title: 'Phần 1.2', sortKey: 1.2 }, { id: 'chapter-9', title: 'Chưa tải', sortKey: 9 }],
  }));
  await f.put(`${id}/chapter-1-10/10.png`, png);
  await f.put(`${id}/chapter-1-10/2.png`, png);
  await f.put(`${id}/chapter-1-2/1.png`, png);
  await f.put(`${id}/chapter-9/metadata.json`, {});
  await f.put(`${id}/cover.webp`, png);
  await f.put(`${id}/plans/private.json`, {});
  await f.put('unrelated/1.png', png);
  await f.put('.env', 'TEST_FIXTURE_ONLY=true');
  const report = await f.build();
  assert.deepEqual([report.series, report.chapters, report.pages], [1, 2, 3]);
  assert.ok(report.warnings.some((warning) => warning.includes('chapter-9')));
  const { series: [series] } = await f.json('catalog.json');
  assert.equal(series.title, 'Truyện mẫu kiểm thử');
  assert.equal(series.author, 'Tác giả mẫu');
  assert.equal(series.sourceUrl, 'https://example.com/mau');
  assert.deepEqual(series.genres, ['Phiêu lưu', 'Hài']);
  assert.deepEqual(series.chapters.map((chapter) => [chapter.title, chapter.number]), [['Phần 1.1', 1.1], ['Phần 1.2', 1.2]]);
  assert.equal(series.cover, `./_media/${encodeURIComponent(id)}/cover.webp`);
  const manifest = await f.json(`data/${id}/chapter-1-10.json`);
  assert.deepEqual(manifest.pages.map((page) => page.name), ['2.png', '10.png']);
  assert.equal(manifest.pages[0].src, `./_media/${encodeURIComponent(id)}/chapter-1-10/2.png`);
  assert.deepEqual((await readdir(f.output)).sort(), ['.nojekyll', 'app.js', 'build-report.json', 'catalog.json', 'data', 'favicon.svg', 'index.html', 'styles.css'].sort());
});

test('series.json được ưu tiên; chapter.json ghi đè thông tin catalog', async (t) => {
  const f = await fixture(t);
  await f.put('sample/series.json', { title: 'Metadata riêng', readingDirection: 'rtl', layout: 'vertical', chapters: [{ id: 'tap-1', title: 'Tên trong catalog', sortKey: 8 }] });
  await f.put('sample/catalog.json', '{catalog lỗi nhưng không được dùng');
  await f.put('sample/tap-1/chapter.json', { title: 'Tập riêng', number: 1.5 });
  await f.put('sample/tap-1/001.png', png);
  await f.build();
  const { series: [series] } = await f.json('catalog.json');
  assert.equal(series.title, 'Metadata riêng');
  assert.equal(series.readingDirection, 'rtl');
  assert.equal(series.layout, 'vertical');
  assert.equal(series.chapters[0].title, 'Tập riêng');
  assert.equal(series.chapters[0].number, 1.5);
});

test('catalog.json lỗi phải báo lỗi và giữ bản build trước', async (t) => {
  const f = await fixture(t);
  await f.previousBuild();
  await f.put('sample/catalog.json', '{');
  await assert.rejects(f.build(), SyntaxError);
  await f.preserved();
});

test('series.json lỗi không được bỏ qua để dùng catalog.json', async (t) => {
  const f = await fixture(t);
  await f.validSeries();
  await f.put('sample/series.json', '{');
  await f.put('sample/catalog.json', { title: 'Không che lỗi' });
  await assert.rejects(f.build(), SyntaxError);
});

test('metadata null không được âm thầm bỏ qua', async (t) => {
  const f = await fixture(t);
  await f.put('sample/catalog.json', 'null');
  await assert.rejects(f.build(), /Metadata bộ truyện không hợp lệ/);
});

test('chapter.json lỗi giữ bản build trước', async (t) => {
  const f = await fixture(t);
  await f.validSeries();
  await f.previousBuild();
  await f.put('sample/tap-1/chapter.json', '{');
  await assert.rejects(f.build(), SyntaxError);
  await f.preserved();
});

test('ảnh rỗng giữ bản build trước', async (t) => {
  const f = await fixture(t);
  await f.validSeries();
  await f.previousBuild();
  await f.put('sample/tap-1/001.png', Buffer.alloc(0));
  await assert.rejects(f.build(), /Ảnh rỗng/);
  await f.preserved();
});

test('thiếu giao diện giữ bản build trước', async (t) => {
  const f = await fixture(t);
  await f.validSeries();
  await f.previousBuild();
  await rm(path.join(f.root, 'site/index.html'));
  await assert.rejects(f.build(), { code: 'ENOENT' });
  await f.preserved();
});

test('thiếu ảnh báo rõ cả hai định dạng metadata được hỗ trợ', async (t) => {
  const f = await fixture(t);
  await f.put('sample/catalog.json', { title: 'Chưa có ảnh', chapters: [{ id: 'tap-1' }] });
  await assert.rejects(f.build(), /series\.json hoặc catalog\.json và ảnh/);
});

test('không cho dọn đầu ra ngoài dist của project', async (t) => {
  const f = await fixture(t);
  await assert.rejects(f.build({ output: f.content }), /Đầu ra phải là dist/);
});

test('URL ảnh Actions cố định theo commit và mã hóa tên thư mục', async (t) => {
  const f = await fixture(t);
  await f.put('truyện mẫu/catalog.json', { title: 'Mẫu', url: 'https://example.com/source' });
  await f.put('truyện mẫu/tập 1/1.png', png);
  const base = mediaBaseFromEnv({ GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'example/comic-fixture', GITHUB_SHA: 'a'.repeat(40) });
  await f.build({ mediaBase: base });
  const manifest = await f.json('data/truyện mẫu/tập 1.json');
  assert.equal(manifest.pages[0].src, `${base}${encodeURIComponent('truyện mẫu')}/${encodeURIComponent('tập 1')}/1.png`);
  assert.equal((await f.json('catalog.json')).series[0].sourceUrl, 'https://example.com/source');
});

test('cấu hình URL ảnh: local, HTTPS riêng và dữ liệu Actions thiếu', () => {
  assert.equal(mediaBaseFromEnv({}), './_media/');
  assert.equal(mediaBaseFromEnv({ MEDIA_BASE_URL: 'https://example.com/images' }), 'https://example.com/images/');
  for (const url of ['http://example.com', 'https://user:pass@example.com', 'https://example.com/?key=value', 'https://example.com/#hash']) {
    assert.throws(() => mediaBaseFromEnv({ MEDIA_BASE_URL: url }));
  }
  assert.throws(() => mediaBaseFromEnv({ GITHUB_ACTIONS: 'true' }), /Thiếu GITHUB_REPOSITORY/);
});
