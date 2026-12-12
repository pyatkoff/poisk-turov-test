'use strict';
// Usage: node tests/search3_design21_header.cjs <local_candidate build directory>
// Render the real header and bundled styles without starting the search app.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');

const root = path.resolve(process.argv[2]);
const origin = 'https://header.invalid';
const prefix = '/_preview/search3-design-21/';
const html = fs.readFileSync(path.join(root, 'poisk-turov/index.php'), 'utf8')
  .split('?>\n').at(-1).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');

async function check(browser, width, height, fallback) {
  const page = await browser.newPage({
    viewport: {width, height}, isMobile: width < 760, locale: 'ru-RU', serviceWorkers: 'block'
  });
  try {
    await page.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      if (req.method() !== 'GET' || url.origin !== origin || !url.pathname.startsWith(prefix))
        return route.abort();
      if (url.pathname === prefix + 'poisk-turov/')
        return route.fulfill({contentType: 'text/html', body: html});
      if (fallback && req.resourceType() === 'font') return route.abort();
      const file = path.resolve(root, url.pathname.slice(prefix.length));
      if (file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile())
        return route.fulfill({path: file});
      return route.abort();
    });
    await page.goto(origin + prefix + 'poisk-turov/');
    for (const size of [16, 20, 28, 32]) {
      const data = await page.evaluate(async size => {
        const doc = document.documentElement;
        doc.classList.toggle('quality-text-200', size === 32);
        doc.style.setProperty('font-size', size + 'px', 'important');
        const badge = document.querySelector('.at-global-header__inner > span.at-global-header__actions');
        badge.getBoundingClientRect();
        await document.fonts.ready;
        const rect = el => el.getBoundingClientRect().toJSON();
        const range = document.createRange();
        range.selectNodeContents(badge);
        return {
          overflow: doc.scrollWidth - doc.clientWidth,
          title: rect(document.querySelector('.at-global-header__inner > strong')).width,
          logo: rect(document.querySelector('.at-global-header__logo')),
          badge: rect(badge), text: badge.innerText.replace(/\s+/g, ' '),
          font: parseFloat(getComputedStyle(badge).fontSize),
          lines: Array.from(range.getClientRects(), line => line.toJSON())
        };
      }, size);
      const {overflow, title, logo, badge, text, font, lines} = data;
      const tag = width + 'px, root ' + size + 'px, fallback=' + fallback;
      assert.ok(overflow <= 0, tag + ' page overflow');
      assert.equal(text, 'Дизайн 2.1', tag);
      assert.equal(font, size * 0.875, tag);
      assert.equal(title > 0, width > 540, tag);
      assert.ok(logo.width >= 128 && logo.left >= 16, tag + ' logo');
      assert.ok(badge.left >= logo.right + 12 && badge.right <= width - 16, tag + ' gutters');
      assert.ok(lines.length > 0 && lines.length <= 2, tag);
      if (size <= 20 || width >= 390) assert.equal(lines.length, 1, tag);
      for (const line of lines) {
        assert.ok(line.left >= badge.left && line.right <= badge.right &&
          line.top >= badge.top && line.bottom <= badge.bottom, tag + ' clipped text');
      }
    }
    console.log('PASS', width, height, fallback ? 'fallback' : 'bundle', '4 sizes');
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM});
  try {
    for (const [w, h] of [[320,568], [340,680], [360,740], [390,844], [430,932],
      [540,800], [541,800], [1024,768], [1025,768], [1280,720], [1440,900]]) {
      await check(browser, w, h, false);
    }
    await check(browser, 320, 568, true);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
