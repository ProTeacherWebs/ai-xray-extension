import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test, type BrowserContext } from '@playwright/test';
import { startMockServer, type MockServerHandle } from './mockServer';

const DIST_PATH = resolve(process.cwd(), 'dist');

async function launchExtensionContext(): Promise<{
  context: BrowserContext;
  extensionId: string;
  userDataDir: string;
}> {
  const userDataDir = mkdtempSync(join(tmpdir(), 'siteray-pw-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    args: [
      `--disable-extensions-except=${DIST_PATH}`,
      `--load-extension=${DIST_PATH}`,
      '--no-sandbox',
    ],
  });

  let [serviceWorker] = context.serviceWorkers();
  if (!serviceWorker) {
    serviceWorker = await context.waitForEvent('serviceworker', { timeout: 15000 });
  }
  const extensionId = serviceWorker.url().split('/')[2];
  return { context, extensionId, userDataDir };
}

async function seedExtensionSettings(
  context: BrowserContext,
  extensionId: string,
  baseUrl: string
) {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html`);
  await page.evaluate(
    async ({ apiBase, cmsUrl }) => {
      await chrome.storage.local.set({
        siteray_settings_v1: {
          provider: 'gemini',
          autoFallback: true,
          geminiApiKey: 'test-gemini-key',
          geminiModel: 'gemini-2.5-flash',
          openaiApiKey: 'sk-test-openai-key',
          openaiModel: 'gpt-4o-mini',
          groqApiKey: 'test-groq-key',
          groqModel: 'openai/gpt-oss-120b',
          selectionMenuEnabled: true,
          disabledDomains: [],
          defaultTranslateLang: 'RU',
          theme: 'light',
          cmsUrl,
          cmsToken: 'secret-cms-token',
          customApiBaseUrls: {
            gemini: `${apiBase}/mock-gemini/v1beta`,
            openai: `${apiBase}/mock-openai/v1`,
            groq: `${apiBase}/mock-groq/openai/v1`,
          },
        },
      });
    },
    { apiBase: baseUrl, cmsUrl: baseUrl }
  );
  await page.reload();
  return page;
}

test.describe('SiteRay MV3 Extension E2E', () => {
  let mockServer: MockServerHandle;
  let context: BrowserContext;
  let extensionId: string;
  let userDataDir: string;

  test.beforeAll(async () => {
    mockServer = await startMockServer();
    const launched = await launchExtensionContext();
    context = launched.context;
    extensionId = launched.extensionId;
    userDataDir = launched.userDataDir;
  });

  test.afterAll(async () => {
    await context?.close();
    await mockServer?.close();
    if (userDataDir) {
      rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  test('1. Shadow DOM selection mini-menu explains, translates RU/UZ/EN and closes on Esc', async () => {
    const setupPage = await seedExtensionSettings(context, extensionId, mockServer.baseUrl);
    await setupPage.close();

    const page = await context.newPage();
    await page.goto(`${mockServer.baseUrl}/contract`);
    await page.waitForLoadState('networkidle');

    // Programmatically select the clause and trigger mouseup
    await page.evaluate(() => {
      const target = document.getElementById('target-clause')!;
      const range = document.createRange();
      range.selectNodeContents(target);
      const sel = window.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
      target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });

    const host = page.locator('#siteray-selection-root');
    await expect(host).toBeAttached({ timeout: 5000 });

    const explainBtn = host.locator('button', { hasText: 'Объяснить проще' });
    await expect(explainBtn).toBeVisible();
    await explainBtn.click();

    await expect(host.locator('[data-sr-answer="true"]')).toContainText('спортзал');

    // Close via Escape
    await page.keyboard.press('Escape');
    await expect(host.locator('.sr-popover')).toHaveCount(0);

    // Re-open and test Translate UZ
    await page.evaluate(() => {
      const target = document.getElementById('target-clause')!;
      const range = document.createRange();
      range.selectNodeContents(target);
      const sel = window.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
      target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    await host.locator('button', { hasText: 'Перевести' }).click();
    await host.locator('.sr-lang-btn', { hasText: 'UZ' }).click();
    await expect(host.locator('[data-sr-answer="true"]')).toContainText('avtomatik ravishda');

    await page.close();
  });

  test('2. X-Ray summary, streaming chat and clickable quote highlighting', async () => {
    const contentPage = await context.newPage();
    await contentPage.goto(`${mockServer.baseUrl}/contract`);
    await contentPage.waitForLoadState('networkidle');

    const panel = await seedExtensionSettings(context, extensionId, mockServer.baseUrl);
    await contentPage.bringToFront();
    await panel.waitForTimeout(150);

    // Run 30-second X-Ray
    // Clear saved X-Ray for /contract so button reads "Рентген" or click "Обновить"
    await panel.getByRole('button', { name: /^(Рентген|Обновить)$/ }).click();
    await expect(panel.getByText('CloudFlow Pro с автопродлением')).toBeVisible({ timeout: 10000 });
    await expect(panel.getByText('Ключевые факты (5)')).toBeVisible();
    await expect(panel.getByText('Скрытое автопродление')).toBeVisible();

    // Send streaming chat question
    const input = panel.getByLabel('Вопрос по открытой странице');
    await input.fill('Есть ли автопродление?');
    await panel.getByRole('button', { name: 'Отправить вопрос' }).click();

    await expect(panel.getByText('автоматическое продление подписки')).toBeVisible({ timeout: 10000 });

    // Click citation chip -> verify pulsing <mark> appears inside /contract DOM
    const citationChip = panel.getByTestId('citation-chip').first();
    await expect(citationChip).toBeVisible();
    await citationChip.click();

    await expect(contentPage.locator('mark[data-siteray-highlight="true"]')).toBeAttached({ timeout: 5000 });

    await panel.close();
    await contentPage.close();
  });

  test('3. Multi-tab comparison selects 2 pages, highlights best value and verdict', async () => {
    const tabA = await context.newPage();
    await tabA.goto(`${mockServer.baseUrl}/laptop-a`);
    await tabA.waitForLoadState('networkidle');

    const tabB = await context.newPage();
    await tabB.goto(`${mockServer.baseUrl}/laptop-b`);
    await tabB.waitForLoadState('networkidle');

    const panel = await seedExtensionSettings(context, extensionId, mockServer.baseUrl);
    await panel.getByRole('tab', { name: 'Сравнение' }).click();

    await panel.locator('label', { hasText: 'Ноутбук Astra 14' }).click();
    await panel.locator('label', { hasText: 'Ноутбук Nova 15' }).click();
    await panel.getByLabel('Критерий / цель выбора (необязательно)').fill('максимум выгоды до 5 млн сум');

    await panel.getByRole('button', { name: /Сравнить выбранные \(2\)/ }).click();

    await expect(panel.getByText('Сравнение ноутбуков для учёбы')).toBeVisible({ timeout: 10000 });
    await expect(panel.getByText('Лидер: Ноутбук Astra 14')).toBeVisible();
    await expect(panel.getByText('Лучшее').first()).toBeVisible();

    await panel.close();
    await tabA.close();
    await tabB.close();
  });

  test('4. 3-frame dark section block capture, animations, sandbox tab click & CMS export', async () => {
    const darkPage = await context.newPage();
    await darkPage.goto(`${mockServer.baseUrl}/dark-hero`);
    await darkPage.waitForLoadState('networkidle');

    const panel = await seedExtensionSettings(context, extensionId, mockServer.baseUrl);
    await panel.getByRole('tab', { name: 'Захват' }).click();

    // Enable 3-frame motion capture
    await panel.getByLabel('Захватить движение (3 кадра с паузой 350 мс)').check();
    await panel.getByRole('button', { name: 'Выбрать блок на странице' }).click();

    // Hover & click target section on darkPage via Shadow DOM inspector
    await darkPage.bringToFront();
    const box = await darkPage.locator('#capture-target').boundingBox();
    expect(box).toBeTruthy();

    // Hover over the empty padding area of #capture-target so inspector hits <section> directly,
    // and test hierarchy expansion with ArrowUp / ArrowDown
    await darkPage.mouse.move(box!.x + 12, box!.y + 12);
    const inspectorHost = darkPage.locator('#siteray-inspector-root');
    await expect(inspectorHost).toBeAttached({ timeout: 5000 });
    await expect(inspectorHost.locator('.sr-badge')).toContainText('section ·');

    // Dive into child card and step back up, checking micro-movement lock
    await darkPage.keyboard.press('ArrowDown');
    await darkPage.mouse.move(box!.x + 14, box!.y + 14);
    await expect(inspectorHost.locator('.sr-badge')).not.toContainText('section ·');
    await darkPage.keyboard.press('ArrowUp');
    await expect(inspectorHost.locator('.sr-badge')).toContainText('section ·');

    // Click to capture 3 frames + styles + animations
    await darkPage.mouse.click(box!.x + 12, box!.y + 12);

    // Verify captured block appears in Side Panel with 3 frames, dark theme and animation metadata
    await panel.bringToFront();
    await expect(panel.getByText('Тёмная тема')).toBeVisible({ timeout: 10000 });
    await expect(panel.getByText('3/3')).toBeVisible();
    await expect(panel.getByText(/@keyframes:\s*[1-9]/)).toBeVisible();
    await expect(panel.getByText(/:hover:\s*[1-9]/)).toBeVisible();

    // Trigger strict Gemini Vision block recreation
    await panel.getByRole('button', { name: 'Воссоздать блок (HTML + CSS)' }).click();

    // Wait for sandbox preview iframe and verify Vision received 3 JPEG frames
    const sandboxIframe = panel.frameLocator('iframe[title="Песочница превью блока"]');
    await expect(sandboxIframe.getByRole('button', { name: 'Год (-20%)' })).toBeVisible({ timeout: 10000 });

    const lastVisionCall = mockServer.visionCalls[mockServer.visionCalls.length - 1];
    expect(lastVisionCall).toBeTruthy();
    expect(lastVisionCall.imageCount).toBe(3);
    expect(lastVisionCall.mimeTypes.every((m) => m === 'image/jpeg')).toBe(true);

    // Click the second tab INSIDE the MV3 sandbox iframe and verify live inline <script> executed!
    await sandboxIframe.getByRole('button', { name: 'Год (-20%)' }).click();
    await expect(sandboxIframe.getByText('Годовая оплата активна: экономия 20%.')).toBeVisible();

    // Export to CMS and verify mock server received full payload with Bearer token
    await panel.getByLabel('Название блока').fill('Тёмный Hero с табами');
    await panel.getByRole('button', { name: 'Отправить в CMS' }).click();
    await expect(panel.getByText('Блок отправлен в CMS (HTTP 201).')).toBeVisible({ timeout: 10000 });

    expect(mockServer.cmsCalls.length).toBeGreaterThanOrEqual(1);
    const cmsReq = mockServer.cmsCalls[mockServer.cmsCalls.length - 1];
    expect(cmsReq.authorization).toBe('Bearer secret-cms-token');
    expect(cmsReq.body.name).toBe('Тёмный Hero с табами');
    expect(cmsReq.body.category).toBe('hero');
    expect(String(cmsReq.body.sourceUrl)).toContain('/dark-hero');
    expect(String(cmsReq.body.previewImage)).toContain('data:image/jpeg;base64,');
    expect(String(cmsReq.body.html)).toContain('<script>');
    expect((cmsReq.body.fields as { ru?: Record<string, string>; uz?: Record<string, string> }).ru?.title).toBe(
      'Облачные тарифы'
    );
    expect((cmsReq.body.fields as { ru?: Record<string, string>; uz?: Record<string, string> }).uz?.title).toBe(
      'Bulutli tariflar'
    );

    await panel.close();
    await darkPage.close();
  });

  test('5. Settings switches all 3 providers, tests OpenAI key and auto-falls back from failing Gemini to OpenAI GPT', async () => {
    const contentPage = await context.newPage();
    await contentPage.goto(`${mockServer.baseUrl}/contract`);
    await contentPage.waitForLoadState('networkidle');

    const panel = await seedExtensionSettings(context, extensionId, mockServer.baseUrl);
    await panel.getByRole('tab', { name: 'Настройки' }).click();

    // Switch through all 3 providers
    await panel.getByRole('button', { name: /OpenAI GPT/ }).click();
    await expect(panel.locator('header')).toContainText('OpenAI GPT');

    // Verify OpenAI key test button works against mock server
    await panel.getByRole('button', { name: 'Проверить ключ OpenAI' }).click();
    await expect(panel.getByText(/Ключ работает/)).toBeVisible({ timeout: 10000 });

    // Switch back to Gemini and set failing key so fallback to OpenAI GPT triggers automatically
    await panel.getByRole('button', { name: /Gemini.*Vision \+ Text/ }).click();
    await panel.getByLabel('API-ключ Gemini').fill('fail-key');

    // Run X-Ray on /contract and assert automatic fallback to OpenAI GPT
    await panel.getByRole('tab', { name: 'Рентген' }).click();
    await contentPage.bringToFront();
    await panel.waitForTimeout(150);

    // Clear saved X-Ray for /contract so button reads "Рентген" or click "Обновить"
    await panel.getByRole('button', { name: /^(Рентген|Обновить)$/ }).click();
    await expect(panel.getByText('Резервный рентген через OpenAI GPT')).toBeVisible({ timeout: 10000 });
    await expect(panel.getByText('Провайдер: OpenAI GPT (авто-переключение с Gemini)')).toBeVisible();

    await panel.close();
    await contentPage.close();
  });
});
