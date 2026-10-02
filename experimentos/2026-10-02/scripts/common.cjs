// Browser setup shared by solve.cjs and compare.cjs.
const path = require('path');
const { chromium } = require('playwright');

const BASE_URL = process.env.ATRIDIS_URL || 'http://localhost:8000';
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(ROOT, '../../api/data/default');
const INPUT_FILES = ['professors', 'disciplines', 'classes', 'preferences', 'eligibility']
  .map(sheet => path.join(DATA_DIR, `Input data 2026 Anonimizado - ${sheet}.csv`));
const WIDTH = 1440;

async function launch() {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: WIDTH, height: 1000 },
    deviceScaleFactor: 2,
    colorScheme: 'light',
    acceptDownloads: true,
    locale: 'pt-BR',
  });
  return { browser, page: await context.newPage() };
}

/** Opens the app and loads the default instance through "Importar tudo". */
async function importData(page) {
  await page.goto(BASE_URL);
  await page.getByRole('button', { name: 'Importar tudo' }).first().click();
  await page.locator('input[type=file][multiple]').setInputFiles(INPUT_FILES);
  await page.getByRole('dialog').waitFor({ state: 'hidden', timeout: 15000 });
}

/**
 * Grows the viewport until the main panel no longer scrolls.
 *
 * The page scrolls an inner panel, not the document, so a fullPage
 * screenshot stops at the viewport and boxes measured after a scroll do not
 * match a clip. With nothing scrolled, a bounding box is a page coordinate.
 */
async function fitViewport(page) {
  const height = await page.evaluate(() => {
    const scrollers = [...document.querySelectorAll('div')].filter((el) => {
      const overflow = getComputedStyle(el).overflowY;
      return (overflow === 'auto' || overflow === 'scroll') && el.scrollHeight > el.clientHeight;
    });
    scrollers.forEach((el) => { el.scrollTop = 0; });
    const tallest = Math.max(0, ...scrollers.map(el => el.scrollHeight));
    return tallest + 80;
  });
  await page.setViewportSize({ width: WIDTH, height: Math.max(1000, Math.ceil(height)) });
  // Recharts re-measures on resize
  await page.waitForTimeout(1500);
}

/** The page's content column, which every figure is cropped to. */
async function contentColumn(page, heading) {
  return page.getByRole('heading', { name: heading }).locator('xpath=..').boundingBox();
}

module.exports = { ROOT, DATA_DIR, launch, importData, fitViewport, contentColumn };
