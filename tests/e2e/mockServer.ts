import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface RecordedVisionCall {
  imageCount: number;
  mimeTypes: string[];
  prompt: string;
}

export interface RecordedCmsCall {
  authorization?: string;
  body: Record<string, unknown>;
}

export interface MockServerHandle {
  baseUrl: string;
  visionCalls: RecordedVisionCall[];
  cmsCalls: RecordedCmsCall[];
  close: () => Promise<void>;
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

function sendHtml(res: ServerResponse, html: string): void {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

function sendJson(res: ServerResponse, data: unknown, status = 200): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(JSON.stringify(data));
}

function buildGeneratedBlockHtml(baseUrl: string): string {
  return `<section class="cb-block-demo">
  <style>
    .cb-block-demo {
      background: #0d1117;
      color: #f0f6fc;
      padding: 40px 28px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      border-radius: 14px;
    }
    .cb-block-demo .cb-tabs {
      display: inline-flex;
      gap: 8px;
      margin-bottom: 20px;
      background: #161b22;
      padding: 6px;
      border-radius: 10px;
      border: 1px solid #30363d;
    }
    .cb-block-demo .cb-tab-btn {
      background: transparent;
      color: #8b949e;
      border: none;
      padding: 8px 14px;
      border-radius: 7px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
    }
    .cb-block-demo .cb-tab-btn.is-active {
      background: #e86f52;
      color: #ffffff;
    }
    .cb-block-demo .cb-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 16px;
    }
    .cb-block-demo .cb-card {
      background: #161b22;
      border: 1px solid #30363d;
      border-radius: 12px;
      padding: 18px;
      transition: transform 220ms ease, box-shadow 220ms ease;
    }
    .cb-block-demo .cb-card:hover {
      transform: translateY(-4px);
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
    }
    .cb-block-demo .cb-card img {
      width: 100%;
      height: 110px;
      object-fit: cover;
      border-radius: 8px;
      background: linear-gradient(135deg, #1f2937, #0d1117);
      display: block;
      margin-bottom: 12px;
    }
    .cb-block-demo .cb-panel[hidden] {
      display: none;
    }
    @media (max-width: 640px) {
      .cb-block-demo .cb-grid {
        grid-template-columns: 1fr;
      }
    }
  </style>
  <h2 data-field="title" style="margin: 0 0 12px; font-size: 26px;">Облачные тарифы</h2>
  <div class="cb-tabs" role="tablist">
    <button type="button" class="cb-tab-btn is-active" data-tab-target="monthly">Месяц</button>
    <button type="button" class="cb-tab-btn" data-tab-target="yearly">Год (-20%)</button>
  </div>
  <div class="cb-panel" data-tab-panel="monthly">
    <div class="cb-grid">
      <article class="cb-card">
        <img src="${baseUrl}/assets/card-1.svg" alt="Start" referrerpolicy="no-referrer" />
        <h3 data-field="card1_title">Start</h3>
        <p data-field="card1_price">99 000 сум/мес</p>
      </article>
      <article class="cb-card">
        <img src="${baseUrl}/assets/card-2.svg" alt="Team" referrerpolicy="no-referrer" />
        <h3 data-field="card2_title">Team</h3>
        <p data-field="card2_price">240 000 сум/мес</p>
      </article>
      <article class="cb-card">
        <img src="${baseUrl}/assets/card-1.svg" alt="Scale" referrerpolicy="no-referrer" />
        <h3 data-field="card3_title">Scale</h3>
        <p data-field="card3_price">490 000 сум/мес</p>
      </article>
    </div>
  </div>
  <div class="cb-panel" data-tab-panel="yearly" hidden>
    <p data-field="yearly_note" style="font-size: 18px; color: #86efac;">Годовая оплата активна: экономия 20%.</p>
  </div>
  <script>
    const buttons = document.querySelectorAll('.cb-block-demo .cb-tab-btn');
    const panels = document.querySelectorAll('.cb-block-demo .cb-panel');
    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-tab-target');
        buttons.forEach((b) => b.classList.toggle('is-active', b === btn));
        panels.forEach((p) => {
          const active = p.getAttribute('data-tab-panel') === target;
          if (active) p.removeAttribute('hidden');
          else p.setAttribute('hidden', '');
        });
      });
    });
    if (typeof IntersectionObserver !== 'undefined') {
      const observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) entry.target.style.opacity = '1';
        });
      });
      document.querySelectorAll('.cb-block-demo .cb-card').forEach((card) => observer.observe(card));
    }
  </script>
</section>`;
}

export async function startMockServer(): Promise<MockServerHandle> {
  const visionCalls: RecordedVisionCall[] = [];
  const cmsCalls: RecordedCmsCall[] = [];

  let baseUrl = '';

  const server = createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', baseUrl || 'http://127.0.0.1');
    const pathname = reqUrl.pathname;

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      });
      res.end();
      return;
    }

    // SVG image assets for fixture pages
    if (pathname.startsWith('/assets/card-')) {
      const color = pathname.includes('card-2') ? '#e86f52' : '#2f81f7';
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      res.end(
        `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240" viewBox="0 0 400 240"><rect width="400" height="240" fill="#161b22"/><circle cx="200" cy="120" r="64" fill="${color}" opacity="0.85"/></svg>`
      );
      return;
    }

    // Fixture Page A: Contract / SaaS pricing page
    if (pathname === '/contract') {
      sendHtml(
        res,
        `<!doctype html>
<html lang="ru">
<head><meta charset="utf-8"><title>Договор CloudFlow Pro</title></head>
<body style="font-family: sans-serif; margin: 24px; line-height: 1.6;">
  <nav><a href="/">Главная</a> | <a href="/docs">Документы</a></nav>
  <div class="cookie-banner">Мы используем файлы cookie для аналитики</div>
  <main>
    <h1>Договор оферты CloudFlow Pro</h1>
    <p id="target-clause">Подписка продлевается автоматически на следующий год, если отмена не оформлена за 14 дней до окончания периода.</p>
    <p>Базовая стоимость тарифа составляет 290 000 сум/мес при оплате за 12 месяцев.</p>
    <ul>
      <li>Хранилище 100 ГБ SSD</li>
      <li>Резервное копирование каждые 6 часов</li>
      <li>Штраф за досрочное расторжение составляет 30% остатка</li>
    </ul>
    <table>
      <tr><th>Тариф</th><th>Цена</th><th>Лимит</th></tr>
      <tr><td>Start</td><td>120 000 сум</td><td>10 ГБ</td></tr>
      <tr><td>Pro</td><td>290 000 сум</td><td>100 ГБ</td></tr>
    </table>
  </main>
</body>
</html>`
      );
      return;
    }

    // Fixture Page B: Laptop A
    if (pathname === '/laptop-a') {
      sendHtml(
        res,
        `<!doctype html>
<html lang="ru">
<head><meta charset="utf-8"><title>Ноутбук Astra 14</title></head>
<body style="font-family: sans-serif; margin: 24px;">
  <main>
    <h1>Ноутбук Astra 14</h1>
    <p>Цена: 4 700 000 сум</p>
    <ul><li>16 ГБ RAM</li><li>512 ГБ SSD</li><li>Вес 1.35 кг</li><li>Гарантия 12 месяцев</li></ul>
  </main>
</body>
</html>`
      );
      return;
    }

    // Fixture Page C: Laptop B
    if (pathname === '/laptop-b') {
      sendHtml(
        res,
        `<!doctype html>
<html lang="ru">
<head><meta charset="utf-8"><title>Ноутбук Nova 15</title></head>
<body style="font-family: sans-serif; margin: 24px;">
  <main>
    <h1>Ноутбук Nova 15</h1>
    <p>Цена: 5 400 000 сум</p>
    <ul><li>8 ГБ RAM</li><li>256 ГБ SSD</li><li>Вес 1.7 кг</li><li>Гарантия 24 месяца</li></ul>
  </main>
</body>
</html>`
      );
      return;
    }

    // Fixture Page D: Dark hero section with cards, keyframes, transitions & :hover
    if (pathname === '/dark-hero') {
      sendHtml(
        res,
        `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <title>Dark Hero Demo</title>
  <style>
    body { margin: 0; background: #0d1117; color: #f0f6fc; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    @keyframes srFloat {
      0%, 100% { transform: translateY(0px); }
      50% { transform: translateY(-6px); }
    }
    .hero-section {
      padding: 40px 32px;
      background: #0d1117;
      min-height: 440px;
    }
    .hero-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 20px;
      margin-top: 24px;
    }
    .hero-card {
      background: #161b22;
      border: 1px solid #30363d;
      border-radius: 12px;
      padding: 18px;
      transition: transform 240ms ease, box-shadow 240ms ease, border-color 240ms ease;
      animation: srFloat 3.2s ease-in-out infinite;
    }
    .hero-card:hover {
      transform: translateY(-6px);
      box-shadow: 0 14px 32px rgba(232, 111, 82, 0.25);
      border-color: #e86f52;
    }
    .hero-card img {
      width: 100%;
      height: 120px;
      object-fit: cover;
      border-radius: 8px;
      display: block;
      margin-bottom: 12px;
    }
    .hero-btn {
      background: #e86f52;
      color: #fff;
      border: none;
      border-radius: 8px;
      padding: 10px 18px;
      font-weight: 600;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <section class="hero-section" id="capture-target">
    <h1 style="margin: 0 0 8px; font-size: 32px;">Тёмная секция с карточками</h1>
    <p style="margin: 0 0 16px; color: #8b949e;">Демонстрация анимаций, теней и hover-эффектов.</p>
    <button class="hero-btn" type="button">Попробовать</button>
    <div class="hero-grid">
      <article class="hero-card">
        <img src="${baseUrl}/assets/card-1.svg" alt="Card 1" />
        <h3>Start</h3>
        <p>99 000 сум/мес</p>
      </article>
      <article class="hero-card">
        <img src="${baseUrl}/assets/card-2.svg" alt="Card 2" />
        <h3>Team</h3>
        <p>240 000 сум/мес</p>
      </article>
      <article class="hero-card">
        <img src="${baseUrl}/assets/card-1.svg" alt="Card 3" />
        <h3>Scale</h3>
        <p>490 000 сум/мес</p>
      </article>
    </div>
  </section>
</body>
</html>`
      );
      return;
    }

    // Mock Gemini streaming SSE chat
    if (pathname.startsWith('/mock-gemini/v1beta/models/') && pathname.includes(':streamGenerateContent')) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
      });
      const chunks = [
        'В договоре указано ',
        'автоматическое продление подписки на следующий год. ',
        '<<<CITATIONS>>>["Подписка продлевается автоматически на следующий год"]<<<END_CITATIONS>>>',
      ];
      for (const chunk of chunks) {
        const payload = { candidates: [{ content: { parts: [{ text: chunk }] } }] };
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
      res.end();
      return;
    }

    // Mock Gemini generateContent (text + Vision)
    if (pathname.startsWith('/mock-gemini/v1beta/models/') && pathname.includes(':generateContent')) {
      if (reqUrl.searchParams.get('key') === 'fail-key') {
        sendJson(res, { error: { message: 'simulated gemini outage' } }, 503);
        return;
      }
      const body = await readJsonBody(req);
      const contents = (body.contents as Array<{ parts?: Array<{ text?: string; inline_data?: { mime_type?: string; data?: string } }> }>) || [];
      const parts = contents[0]?.parts || [];
      const imageParts = parts.filter((p) => Boolean(p.inline_data?.data));
      const textPrompt = parts.map((p) => p.text || '').join('\n');

      let replyText = 'Готово';

      if (imageParts.length > 0) {
        visionCalls.push({
          imageCount: imageParts.length,
          mimeTypes: imageParts.map((p) => p.inline_data?.mime_type || ''),
          prompt: textPrompt,
        });

        if (textPrompt.includes('дизайн-промпт')) {
          replyText = '## Композиция и иерархия\nТёмная секция с 3 карточками.\n## Анимации и микровзаимодействия\n@keyframes srFloat (3.2s), hover translateY(-6px).';
        } else {
          replyText = JSON.stringify({
            name: 'Тёмный Hero с табами',
            category: 'hero',
            html: buildGeneratedBlockHtml(baseUrl),
            fields: {
              ru: { title: 'Облачные тарифы', card1_title: 'Start' },
              uz: { title: 'Bulutli tariflar', card1_title: 'Start' },
            },
          });
        }
      } else if (textPrompt.includes('Объясни этот фрагмент')) {
        replyText = 'Простое объяснение: если не отменить подписку заранее, деньги спишутся снова. Пример: как годовой абонемент в спортзал.';
      } else if (textPrompt.includes('Переведи следующий текст')) {
        if (textPrompt.includes('узбекский')) {
          replyText = 'Obuna keyingi yilga avtomatik ravishda uzaytiriladi.';
        } else if (textPrompt.includes('английский')) {
          replyText = 'The subscription renews automatically for the next year.';
        } else {
          replyText = 'Подписка продлевается автоматически на следующий год.';
        }
      } else if (textPrompt.includes('Проанализируй фрагмент на предмет подвоха')) {
        replyText = 'Риск: скрытое автопродление за 14 дней до конца срока.';
      } else if (textPrompt.includes('в "keyFacts"') || textPrompt.includes('"keyFacts"')) {
        replyText = JSON.stringify({
          summary: 'Договор облачного сервиса CloudFlow Pro с автопродлением и штрафом за расторжение.',
          keyFacts: [
            { text: 'Тариф Pro стоит 290 000 сум/мес', quote: 'Базовая стоимость тарифа составляет 290 000 сум/мес' },
            { text: 'Доступно 100 ГБ SSD', quote: 'Хранилище 100 ГБ SSD' },
            { text: 'Автопродление каждый год', quote: 'Подписка продлевается автоматически на следующий год' },
            { text: 'Отмена требуется за 14 дней', quote: 'если отмена не оформлена за 14 дней' },
            { text: 'Штраф за расторжение 30%', quote: 'Штраф за досрочное расторжение составляет 30%' },
          ],
          risks: [
            {
              title: 'Скрытое автопродление',
              description: 'Спишутся деньги на год вперёд без ручного подтверждения.',
              severity: 'high',
              quote: 'Подписка продлевается автоматически на следующий год',
            },
          ],
        });
      } else if (textPrompt.includes('Сравни ')) {
        replyText = JSON.stringify({
          title: 'Сравнение ноутбуков для учёбы',
          rows: [
            {
              criterion: 'Цена',
              category: 'price',
              values: ['4 700 000 сум', '5 400 000 сум'],
              bestTabIndex: 0,
            },
            {
              criterion: 'Память и диск',
              category: 'specs',
              values: ['16 ГБ RAM / 512 ГБ SSD', '8 ГБ RAM / 256 ГБ SSD'],
              bestTabIndex: 0,
            },
            {
              criterion: 'Гарантия',
              category: 'pros',
              values: ['12 месяцев', '24 месяца'],
              bestTabIndex: 1,
            },
          ],
          verdict: {
            winnerTabIndex: 0,
            winnerLabel: 'Ноутбук Astra 14',
            summary: 'Astra 14 заметно выгоднее до 5 млн сум и оснащён вдвое большей памятью.',
            reasoning: ['Укладывается в бюджет 5 млн сум', '16 ГБ RAM и 512 ГБ SSD'],
          },
        });
      }

      sendJson(res, {
        candidates: [{ content: { parts: [{ text: replyText }] } }],
      });
      return;
    }

    // Mock OpenAI (GPT) API
    if (pathname === '/mock-openai/v1/chat/completions') {
      if (req.headers.authorization === 'Bearer fail-key') {
        sendJson(res, { error: { message: 'simulated openai outage' } }, 503);
        return;
      }
      const body = await readJsonBody(req);
      const messages = (body.messages as Array<{ content?: unknown }>) || [];
      const textPrompt = messages
        .map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)))
        .join('\n');

      let replyText = 'OK';
      if (textPrompt.includes('"keyFacts"')) {
        replyText = JSON.stringify({
          summary: 'Резервный рентген через OpenAI GPT: договор CloudFlow Pro с автопродлением.',
          keyFacts: [
            { text: 'Тариф Pro стоит 290 000 сум/мес', quote: 'Базовая стоимость тарифа составляет 290 000 сум/мес' },
            { text: 'Доступно 100 ГБ SSD', quote: 'Хранилище 100 ГБ SSD' },
            { text: 'Автопродление каждый год', quote: 'Подписка продлевается автоматически на следующий год' },
            { text: 'Отмена требуется за 14 дней', quote: 'если отмена не оформлена за 14 дней' },
            { text: 'Штраф за расторжение 30%', quote: 'Штраф за досрочное расторжение составляет 30%' },
          ],
          risks: [
            {
              title: 'Автопродление договора',
              description: 'Деньги спишутся автоматически без подтверждения.',
              severity: 'high',
              quote: 'Подписка продлевается автоматически на следующий год',
            },
          ],
        });
      }

      sendJson(res, {
        choices: [{ message: { content: replyText } }],
      });
      return;
    }

    // Mock Groq API
    if (pathname === '/mock-groq/openai/v1/chat/completions') {
      sendJson(res, {
        choices: [{ message: { content: 'Ответ от мок Groq' } }],
      });
      return;
    }

    // Mock CMS import endpoint
    if (pathname === '/api/blocks/import' && req.method === 'POST') {
      const body = await readJsonBody(req);
      cmsCalls.push({
        authorization: req.headers.authorization,
        body,
      });
      sendJson(res, { ok: true, id: 'blk_mock_123' }, 201);
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    visionCalls,
    cmsCalls,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
