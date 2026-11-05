// Faz uma execução pela UI e salva as capturas de tela, o JSON de status e o CSV
// da solução.
//
// Uso: node solve.cjs <id-da-execução> <t1> <t2> <t3> <t4> [r1 r2 r3]
// Exige o ambiente de produção na :8000 e NODE_PATH apontando para o Playwright.
const fs = require('fs');
const path = require('path');
const { ROOT, launch, importData, fitViewport, contentColumn } = require('./common.cjs');

const HEADING = 'Configuração do otimizador';

const [runId, t1, t2, t3, t4, r1 = '1', r2 = '1', r3 = '0'] = process.argv.slice(2);
if (!runId || !t4) {
  console.error('usage: node solve.cjs <run-id> <t1> <t2> <t3> <t4> [r1 r2 r3]');
  process.exit(2);
}
const outDir = path.join(ROOT, 'runs', runId);
fs.mkdirSync(outDir, { recursive: true });

async function setNumber(input, value) {
  await input.click();
  await input.press('ControlOrMeta+a');
  await input.fill(String(value));
  await input.press('Tab');
}

(async () => {
  const { browser, page } = await launch();

  let finalStatus = null;
  let jobId = null;
  page.on('response', async (res) => {
    const url = res.url();
    try {
      if (url.includes('/api/solve?') && res.request().method() === 'POST') {
        jobId = (await res.json()).job_id;
      } else if (url.includes('/api/solve/status/')) {
        const body = await res.json();
        if (body.status === 'COMPLETED' || body.status === 'FAILED') finalStatus = body;
      }
    } catch (e) {
      console.error(`could not read ${url}: ${e.message}`);
    }
  });

  await importData(page);
  await page.getByText(HEADING, { exact: true }).first().click();
  await page.getByRole('heading', { name: HEADING }).waitFor();

  // Ordem na página: TO, Δ, DR, PDS; depois fator de relaxação e tempo de cada
  // etapa, e só o tempo na etapa 4.
  const inputs = page.locator('input[inputmode]');
  const count = await inputs.count();
  if (count !== 11) throw new Error(`expected 11 number inputs, found ${count}`);
  const fields = [
    [4, r1], [5, t1],
    [6, r2], [7, t2],
    [8, r3], [9, t3],
    [10, t4],
  ];
  for (const [idx, value] of fields) await setNumber(inputs.nth(idx), value);

  await fitViewport(page);
  await page.screenshot({ path: path.join(outDir, 'setup-full.png') });

  const started = Date.now();
  await page.getByRole('button', { name: 'Executar otimizador' }).click();

  const budget = [t1, t2, t3, t4].reduce((sum, t) => sum + Number(t), 0);
  // Com margem: a execução termina no orçamento, mais build, relatório e fila.
  const deadline = started + (budget + 300) * 1000;
  while (!finalStatus) {
    if (Date.now() > deadline) throw new Error('run did not finish in time');
    await page.waitForTimeout(1000);
  }
  const wallSeconds = (Date.now() - started) / 1000;
  await page.waitForTimeout(2500);

  fs.writeFileSync(path.join(outDir, 'status.json'), JSON.stringify(finalStatus, null, 2));
  fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify({
    runId, jobId, budgets: [t1, t2, t3, t4].map(Number), relaxation: [r1, r2, r3].map(Number),
    wallSeconds, startedAt: new Date(started).toISOString(),
  }, null, 2));

  await fitViewport(page);
  await page.screenshot({ path: path.join(outDir, 'result-full.png') });
  if (finalStatus.status !== 'COMPLETED') throw new Error(`run failed: ${finalStatus.error}`);

  // Figura única: configuração das etapas, botão de execução e ObjectiveLadder,
  // recortada na coluna de conteúdo.
  const content = await contentColumn(page, HEADING);
  const labelBox = await page.getByText('Etapas da otimização', { exact: true }).first().boundingBox();
  const ladder = page.getByText('Etapas da otimização', { exact: true }).nth(1).locator('xpath=../..');
  const ladderBox = await ladder.boundingBox();
  const top = labelBox.y - 10;
  await page.screenshot({
    path: path.join(outDir, 'figura-execucao.png'),
    clip: {
      x: content.x + 12,
      y: top,
      width: content.width - 24,
      height: ladderBox.y + ladderBox.height + 14 - top,
    },
  });
  await ladder.screenshot({ path: path.join(outDir, 'ladder.png') });

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV' }).first().click();
  await (await download).saveAs(path.join(outDir, 'solution.csv'));

  await browser.close();
  console.log(`${runId}: ${finalStatus.data.status} in ${wallSeconds.toFixed(1)}s`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
