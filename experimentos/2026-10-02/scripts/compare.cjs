// Compara soluções na página de comparação da UI e salva as capturas de tela e
// a resposta de /compare.
//
// Uso: node compare.cjs <id-da-comparação> <rótulo>=<csv> <rótulo>=<csv> [...]
// Cada rótulo vira o cabeçalho de coluna da solução, pelo nome do arquivo.
const fs = require('fs');
const path = require('path');
const { ROOT, launch, importData, fitViewport, contentColumn } = require('./common.cjs');

const HEADING = 'Comparação de soluções';

const [compId, ...pairs] = process.argv.slice(2);
if (!compId || pairs.length < 2) {
  console.error('usage: node compare.cjs <comparison-id> <label>=<csv> <label>=<csv> [...]');
  process.exit(2);
}
const outDir = path.join(ROOT, 'comparisons', compId);
const stageDir = path.join(outDir, 'inputs');
fs.mkdirSync(stageDir, { recursive: true });

const files = pairs.map((pair) => {
  const cut = pair.indexOf('=');
  if (cut < 1) throw new Error(`expected <label>=<csv>, got ${pair}`);
  const target = path.join(stageDir, `${pair.slice(0, cut)}.csv`);
  fs.copyFileSync(path.resolve(pair.slice(cut + 1)), target);
  return target;
});

(async () => {
  const { browser, page } = await launch();

  let response = null;
  page.on('response', async (res) => {
    if (!res.url().includes('/api/compare')) return;
    try {
      response = { httpStatus: res.status(), body: await res.json() };
    } catch (e) {
      console.error(`could not read /compare: ${e.message}`);
    }
  });

  await importData(page);
  await page.getByText(HEADING, { exact: true }).first().click();
  const heading = page.getByRole('heading', { name: HEADING });
  await heading.waitFor();
  await heading.locator('xpath=..').locator('input[type=file]').setInputFiles(files);
  await page.getByRole('button', { name: 'Comparar soluções' }).click();

  const deadline = Date.now() + 300 * 1000;
  while (!response) {
    if (Date.now() > deadline) throw new Error('comparison did not finish in time');
    await page.waitForTimeout(500);
  }
  fs.writeFileSync(path.join(outDir, 'compare.json'), JSON.stringify(response, null, 2));
  if (response.httpStatus !== 200) {
    await page.screenshot({ path: path.join(outDir, 'failed.png') });
    throw new Error(`/compare answered ${response.httpStatus}`);
  }

  await page.getByText('Comparação dos resultados globais', { exact: true }).waitFor();
  await page.getByText('Histogramas', { exact: true }).waitFor();
  await page.waitForTimeout(2000);
  await fitViewport(page);
  await page.screenshot({ path: path.join(outDir, 'full.png') });

  const table = page.getByText('Comparação dos resultados globais', { exact: true })
    .locator('xpath=../../../..');
  const charts = page.getByText('Histogramas', { exact: true }).locator('xpath=../../..');
  await table.screenshot({ path: path.join(outDir, 'tabela.png') });
  await charts.screenshot({ path: path.join(outDir, 'histogramas.png') });

  const content = await contentColumn(page, HEADING);
  const tableBox = await table.boundingBox();
  const chartsBox = await charts.boundingBox();
  await page.screenshot({
    path: path.join(outDir, 'figura-comparacao.png'),
    clip: {
      x: content.x + 12,
      y: tableBox.y - 12,
      width: content.width - 24,
      height: chartsBox.y + chartsBox.height + 12 - (tableBox.y - 12),
    },
  });

  await browser.close();
  console.log(`${compId}: compared ${files.length} solutions`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
