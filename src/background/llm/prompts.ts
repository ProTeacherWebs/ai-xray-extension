import type {
  BlockCategory,
  CapturedBlockData,
  ExtractedPage,
  SelectionActionType,
  TranslateLang,
} from '../../shared/types';

export const CITATIONS_START = '<<<CITATIONS>>>';
export const CITATIONS_END = '<<<END_CITATIONS>>>';

export function buildSelectionPrompt(
  action: Exclude<SelectionActionType, 'to-chat'>,
  text: string,
  lang: TranslateLang = 'RU'
): { systemPrompt: string; userPrompt: string } {
  const cleanText = text.trim();

  if (action === 'explain') {
    return {
      systemPrompt:
        'Ты — понятный редактор и эксперт. Отвечай на русском языке, кратко, живо и без воды. Не используй длинное тире.',
      userPrompt: `Объясни этот фрагмент текста максимально просто и понятно, обязательно приведи один конкретный жизненный пример.\n\nФрагмент:\n"""\n${cleanText}\n"""`,
    };
  }

  if (action === 'translate') {
    const langName =
      lang === 'UZ'
        ? 'узбекский язык (латиница)'
        : lang === 'EN'
          ? 'английский язык'
          : 'русский язык';
    return {
      systemPrompt:
        'Ты — точный переводчик. Переводи естественно, сохраняя смысл, цифры, условия и термины. Верни только готовый перевод без лишних вступлений.',
      userPrompt: `Переведи следующий текст на ${langName}:\n\n"""\n${cleanText}\n"""`,
    };
  }

  // 'catch'
  return {
    systemPrompt:
      'Ты — внимательный юрист и фактчекер. Отвечай на русском языке структурированно и по делу. Не используй длинное тире.',
    userPrompt: `Проанализируй фрагмент на предмет подвоха: манипуляции, скрытые условия, автопродления, комиссии, маркетинговые уловки, неточности или размытые формулировки. Если подвохов нет, честно напиши об этом.\n\nФрагмент:\n"""\n${cleanText}\n"""`,
  };
}

export function buildXRayPrompt(page: ExtractedPage): { systemPrompt: string; userPrompt: string } {
  const systemPrompt =
    'Ты — аналитик веб-страниц, договоров, тарифов, новостей и карточек товаров. Отвечай строго валидным JSON без markdown-обёртки. Не используй длинное тире. Приводи только реальные факты и точные короткие цитаты из переданного текста.';

  const userPrompt = `Проанализируй содержимое страницы и верни JSON строго по схеме:
{
  "summary": "Главная суть страницы в 2-3 понятных предложениях на русском языке",
  "keyFacts": [
    { "text": "Факт или цифра", "quote": "короткая дословная цитата из текста страницы (4-14 слов)" }
  ],
  "risks": [
    {
      "title": "Короткий заголовок риска или нюанса",
      "description": "Пояснение, на что обратить внимание",
      "severity": "high" | "medium" | "low",
      "quote": "короткая дословная цитата из текста страницы (4-14 слов)"
    }
  ]
}

Требования:
- В "keyFacts" должно быть ровно 5 ключевых фактов/цифр.
- В "risks" выдели 2-5 реальных рисков, ограничений, скрытых условий или важных нюансов (для договоров, тарифов, новостей или товаров).
- Поле "quote" копируй ДОСЛОВНО из исходного текста, чтобы браузер смог подсветить цитату.

Заголовок: ${page.title}
Домен: ${page.domain}
Найденные цены: ${page.prices.length ? page.prices.join(', ') : 'нет'}

Текст страницы:
"""
${page.text.slice(0, 15000)}
"""`;

  return { systemPrompt, userPrompt };
}

export function buildChatSystemPrompt(page: ExtractedPage): string {
  return `Ты — точный ассистент по конкретной веб-странице.
Отвечай СТРОГО на основе переданного содержимого страницы на русском языке.
Если нужной информации нет на странице, прямо скажи об этом и не выдумывай.
Не используй длинное тире.

В САМОМ КОНЦЕ каждого ответа обязательно добавь блок с 1-3 короткими дословными цитатами из текста страницы (каждая по 4-15 слов), которые подтверждают твой ответ, строго в формате:
${CITATIONS_START}["дословная цитата 1", "дословная цитата 2"]${CITATIONS_END}
Если подходящих цитат нет, верни ${CITATIONS_START}[]${CITATIONS_END}.

Данные страницы:
Заголовок: ${page.title}
URL: ${page.url}
Найденные цены: ${page.prices.length ? page.prices.join(', ') : 'нет'}

Содержимое страницы:
"""
${page.text.slice(0, 15000)}
"""`;
}

export function parseCitationsFromResponse(rawText: string): {
  cleanText: string;
  citations: string[];
} {
  const startIdx = rawText.indexOf(CITATIONS_START);
  if (startIdx === -1) {
    return { cleanText: rawText.trim(), citations: [] };
  }

  const endIdx = rawText.indexOf(CITATIONS_END, startIdx + CITATIONS_START.length);
  const cleanText = rawText.slice(0, startIdx).trim();
  const payloadStr =
    endIdx === -1
      ? rawText.slice(startIdx + CITATIONS_START.length).trim()
      : rawText.slice(startIdx + CITATIONS_START.length, endIdx).trim();

  let citations: string[] = [];
  try {
    const parsed = JSON.parse(payloadStr);
    if (Array.isArray(parsed)) {
      citations = parsed
        .filter((item): item is string => typeof item === 'string')
        .map((s) => s.trim())
        .filter((s) => s.length >= 3)
        .slice(0, 5);
    }
  } catch {
    // ignore malformed citations block
  }

  return { cleanText, citations };
}

export function stripCitationsMarkerForStreaming(rawSoFar: string): string {
  const idx = rawSoFar.indexOf(CITATIONS_START);
  if (idx === -1) return rawSoFar;
  return rawSoFar.slice(0, idx).trimEnd();
}

export function buildComparisonPrompt(
  tabsData: ExtractedPage[],
  userGoal?: string
): { systemPrompt: string; userPrompt: string } {
  const systemPrompt =
    'Ты — аналитик для сравнения товаров, тарифов, услуг и документов. Отвечай строго валидным JSON без markdown-обёртки. Не используй длинное тире.';

  const perTabBudget = Math.max(2500, Math.floor(14000 / Math.max(tabsData.length, 1)));
  const tabsText = tabsData
    .map(
      (t, i) => `=== ВКЛАДКА [${i}] ===
Заголовок: ${t.title}
Домен: ${t.domain}
Цены: ${t.prices.join(', ') || 'не указаны'}
Контент:
${t.text.slice(0, perTabBudget)}`
    )
    .join('\n\n');

  const userPrompt = `Сравни ${tabsData.length} вкладки${userGoal ? ` с учётом цели пользователя: "${userGoal}"` : ''}.
Верни строго JSON по схеме:
{
  "title": "Краткое название сравнения",
  "rows": [
    {
      "criterion": "Название критерия",
      "category": "price" | "specs" | "pros" | "cons" | "nuances",
      "values": ["значение для вкладки 0", "значение для вкладки 1"],
      "bestTabIndex": 0
    }
  ],
  "verdict": {
    "winnerTabIndex": 0,
    "winnerLabel": "Короткое название лучшего варианта",
    "summary": "Чёткий итоговый вердикт (2-3 предложения)",
    "reasoning": ["Аргумент 1", "Аргумент 2"]
  }
}

Требования:
- Массив "values" в каждой строке обязан иметь ровно ${tabsData.length} элемента (по одному на вкладку в том же порядке).
- Включи критерии категорий price (цена), specs (ключевые параметры), pros (плюсы), cons (минусы), nuances (скрытые нюансы).
- "bestTabIndex" должен быть целым индексом (0..${tabsData.length - 1}) или null, если явного лидера в строке нет.
- Не выдумывай факты, которых нет в тексте вкладок.

${tabsText}`;

  return { systemPrompt, userPrompt };
}

export function buildBlockRecreatePrompt(capture: CapturedBlockData): {
  systemPrompt: string;
  userPrompt: string;
} {
  const shortId = capture.id.replace(/[^a-zA-Z0-9]/g, '').slice(-6) || 'x1';
  const scopeClass = `cb-block-${shortId}`;

  const motionContext = capture.captureMotion
    ? `Передано ${capture.screenshots.length} скриншота, снятых с паузой ~350 мс. Сравни кадры и точно воссоздай заметное движение, переходы состояний и анимации.`
    : 'Передан 1 скриншот захваченного блока.';

  const animJson = JSON.stringify(
    {
      webAnimations: capture.animations.webAnimations.slice(0, 12),
      transitions: capture.animations.transitions.slice(0, 15),
      keyframes: capture.animations.keyframes.slice(0, 8),
      hoverRules: capture.animations.hoverRules.slice(0, 15),
    },
    null,
    2
  );

  const systemPrompt =
    'Ты — senior frontend-инженер и верстальщик дизайн-систем. Ты анализируешь скриншоты веб-секции через Vision и возвращаешь строго валидный JSON с самодостаточным HTML + scoped CSS + лёгким inline script. Никакого внешнего Tailwind CDN или внешних JS-библиотек.';

  const userPrompt = `${motionContext}

Задача: точно воссоздай визуально и интерактивно секцию со скриншотов.
Верни строго JSON по схеме:
{
  "name": "Понятное название блока на русском",
  "category": "hero" | "features" | "pricing" | "testimonials" | "cta" | "footer" | "custom",
  "html": "<section class=\\"${scopeClass}\\">...<style>...</style><script>...</script></section>",
  "fields": {
    "ru": { "title": "...", "subtitle": "..." },
    "uz": { "title": "...", "subtitle": "..." }
  }
}

Жёсткие требования к "html":
1. Весь CSS помести внутрь <style> и строго изолируй префиксом .${scopeClass} (не пиши селекторы html, body, * вне скоупа).
2. НЕ подключай Tailwind CDN, Google Fonts CDN или внешние JS-библиотеки.
3. Точно соблюдай тему (${capture.styles.theme}) и фон: ${capture.styles.effectiveBackground}.
4. Сохраняй реальные абсолютные URL изображений из списка ниже, добавляя referrerpolicy="no-referrer", style/CSS object-fit: cover и градиентный фон-заглушку.
5. Добавь лёгкий безопасный inline <script> (без window.top, localStorage, document.cookie):
   - каскадное появление карточек/элементов при скролле через IntersectionObserver;
   - работающие табы/фильтры/аккордеоны (если есть на блоке);
   - мягкое свечение или 3D-наклон карточек при наведении, если это соответствует оригиналу и снятым стилям.
6. Для редактируемых текстов используй атрибуты data-field="ключ" и заполни словарь fields.ru и fields.uz (узбекский на латинице).

Метаданные стилей:
${JSON.stringify(capture.styles, null, 2)}

Реальные изображения (до 10):
${capture.images.length ? capture.images.join('\n') : 'нет'}

Метаданные анимаций, переходов, @keyframes и :hover:
${animJson}

Очищенный HTML-скелет:
${capture.skeletonHtml.slice(0, 7000)}`;

  return { systemPrompt, userPrompt };
}

export function buildDesignPromptInput(capture: CapturedBlockData): {
  systemPrompt: string;
  userPrompt: string;
} {
  const systemPrompt =
    'Ты — арт-директор и UI/UX-архитектор. Составь подробный технический дизайн-промпт на русском языке по скриншотам и снятым стилям блока. Не используй длинное тире.';

  const userPrompt = `На основе ${capture.screenshots.length} скриншот(ов) и снятых технических данных составь подробный, готовый к копированию дизайн-промпт для воссоздания блока.

Обязательные разделы (используй Markdown-заголовки ##):
1. ## Композиция и иерархия
2. ## Сетка и адаптивность (Desktop 1280px, Tablet, Mobile 390px)
3. ## Типографика (гарнитуры, размеры, начертания, межстрочный интервал)
4. ## Цветовые токены (с точным effectiveBackground и темой ${capture.styles.theme})
5. ## Отступы, радиусы и поверхности
6. ## Анимации и микровзаимодействия (реальные тайминги, easing, @keyframes, :hover-эффекты, поведение при скролле и наблюдения по кадрам)
7. ## Контентная структура и локализация (RU / UZ)

Данные блока:
- Тег и селектор: ${capture.tagName} (${capture.selector})
- Размеры: ${Math.round(capture.rect.width)}×${Math.round(capture.rect.height)}px
- Эффективный фон: ${capture.styles.effectiveBackground} (${capture.styles.effectiveBackgroundSource})
- Тема: ${capture.styles.theme}
- Стили: ${JSON.stringify(capture.styles, null, 2)}
- Анимации: ${JSON.stringify(capture.animations, null, 2)}
- Изображения (${capture.images.length}): ${capture.images.join(', ') || 'нет'}`;

  return { systemPrompt, userPrompt };
}

export function extractJsonFromModelText<T>(raw: string): T {
  const trimmed = raw.trim();
  // Strip markdown code fences if model ignored responseMimeType
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate) as T;
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error('Не удалось разобрать JSON-ответ модели. Попробуйте ещё раз.');
  }
}

export const VALID_BLOCK_CATEGORIES: BlockCategory[] = [
  'hero',
  'features',
  'pricing',
  'testimonials',
  'cta',
  'footer',
  'custom',
];
