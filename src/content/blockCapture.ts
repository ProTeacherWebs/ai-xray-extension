import type {
  CapturedAnimationData,
  CapturedBlockData,
  CapturedHoverRule,
  CapturedKeyframeRule,
  CapturedStyleSnapshot,
  CapturedTransition,
  CapturedWebAnimation,
} from '../shared/types';

function resolveAbsoluteUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('javascript:')) {
    return trimmed.startsWith('data:image/') ? trimmed : null;
  }
  try {
    const u = new URL(trimmed, location.href);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      return u.href;
    }
    return null;
  } catch {
    return null;
  }
}

function extractCssUrls(bgImage: string): string[] {
  const urls: string[] = [];
  const re = /url\(\s*["']?([^"')]+)["']?\s*\)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(bgImage)) !== null) {
    const abs = resolveAbsoluteUrl(m[1]);
    if (abs) urls.push(abs);
  }
  return urls;
}

function parseRgba(color: string): { r: number; g: number; b: number; a: number } | null {
  const trimmed = color.trim().toLowerCase();
  if (!trimmed || trimmed === 'transparent') {
    return { r: 0, g: 0, b: 0, a: 0 };
  }
  const rgbMatch = trimmed.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/);
  if (rgbMatch) {
    return {
      r: Number(rgbMatch[1]),
      g: Number(rgbMatch[2]),
      b: Number(rgbMatch[3]),
      a: rgbMatch[4] === undefined ? 1 : Number(rgbMatch[4]),
    };
  }
  const hexMatch = trimmed.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    const h = hexMatch[1];
    if (h.length === 3) {
      return {
        r: parseInt(h[0] + h[0], 16),
        g: parseInt(h[1] + h[1], 16),
        b: parseInt(h[2] + h[2], 16),
        a: 1,
      };
    }
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: 1,
    };
  }
  return null;
}

function relativeLuminance(rgb: { r: number; g: number; b: number }): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
}

function buildShortSelector(el: Element): string {
  const tag = el.tagName.toLowerCase();
  if (el.id) return `${tag}#${el.id}`;
  const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : [];
  if (cls.length > 0) return `${tag}.${cls.join('.')}`;
  return tag;
}

function detectEffectiveBackground(el: Element): {
  background: string;
  source: string;
  theme: 'dark' | 'light';
} {
  let cursor: Element | null = el;
  while (cursor) {
    const cs = getComputedStyle(cursor);
    const bgImg = cs.backgroundImage;
    if (bgImg && bgImg !== 'none' && /gradient\(/i.test(bgImg)) {
      const bgCol = parseRgba(cs.backgroundColor);
      const colorText = parseRgba(cs.color);
      const useDark =
        bgCol && bgCol.a > 0.2
          ? relativeLuminance(bgCol) < 0.45
          : colorText
            ? relativeLuminance(colorText) > 0.55
            : false;
      return {
        background: `${bgImg}${bgCol && bgCol.a > 0.05 ? ` / ${cs.backgroundColor}` : ''}`,
        source: buildShortSelector(cursor),
        theme: useDark ? 'dark' : 'light',
      };
    }

    const parsed = parseRgba(cs.backgroundColor);
    if (parsed && parsed.a > 0.05) {
      return {
        background: cs.backgroundColor,
        source: buildShortSelector(cursor),
        theme: relativeLuminance(parsed) < 0.45 ? 'dark' : 'light',
      };
    }

    cursor = cursor.parentElement;
  }

  return {
    background: 'rgb(255, 255, 255)',
    source: 'default-viewport',
    theme: 'light',
  };
}

function collectStyleSnapshot(el: Element): CapturedStyleSnapshot {
  const rootCs = getComputedStyle(el);
  const eff = detectEffectiveBackground(el);

  const paletteSet = new Set<string>([eff.background]);
  const addColor = (val: string) => {
    const parsed = parseRgba(val);
    if (parsed && parsed.a > 0.08) {
      paletteSet.add(val);
    }
  };
  addColor(rootCs.color);
  addColor(rootCs.borderTopColor);

  const headingEl = el.querySelector('h1, h2, h3, h4');
  const headingCs = headingEl ? getComputedStyle(headingEl) : rootCs;

  const cardStyles: string[] = [];
  const buttonStyles: string[] = [];

  const descendants = Array.from(el.querySelectorAll('*')).slice(0, 80);
  for (const node of descendants) {
    const cs = getComputedStyle(node);
    addColor(cs.backgroundColor);
    addColor(cs.color);
    addColor(cs.borderTopColor);

    const tag = node.tagName.toLowerCase();
    const cls = typeof node.className === 'string' ? node.className : '';
    if (
      cardStyles.length < 4 &&
      (/card|plan|item|tile|feature|panel/i.test(cls) ||
        (tag === 'article' && parseFloat(cs.borderRadius) >= 4))
    ) {
      cardStyles.push(
        `bg:${cs.backgroundColor}; border:${cs.borderTopWidth} ${cs.borderTopColor}; radius:${cs.borderRadius}; padding:${cs.padding}; shadow:${cs.boxShadow}`
      );
    }

    if (
      buttonStyles.length < 4 &&
      (tag === 'button' || (tag === 'a' && (parseFloat(cs.paddingLeft) >= 10 || parseRgba(cs.backgroundColor)?.a)))
    ) {
      buttonStyles.push(
        `${tag}: bg:${cs.backgroundColor}; color:${cs.color}; radius:${cs.borderRadius}; padding:${cs.padding}; font:${cs.fontWeight} ${cs.fontSize}`
      );
    }
  }

  const accentCandidate =
    buttonStyles[0]?.match(/bg:([^;]+)/)?.[1]?.trim() ||
    Array.from(paletteSet).find((c) => {
      const p = parseRgba(c);
      if (!p) return false;
      const spread = Math.max(p.r, p.g, p.b) - Math.min(p.r, p.g, p.b);
      return spread > 45;
    }) ||
    rootCs.color;

  return {
    effectiveBackground: eff.background,
    effectiveBackgroundSource: eff.source,
    theme: eff.theme,
    textColor: rootCs.color,
    borderColor: rootCs.borderTopColor,
    accentColor: accentCandidate,
    palette: Array.from(paletteSet).slice(0, 10),
    fonts: {
      headingFamily: headingCs.fontFamily,
      headingSize: headingCs.fontSize,
      headingWeight: headingCs.fontWeight,
      bodyFamily: rootCs.fontFamily,
      bodySize: rootCs.fontSize,
      bodyWeight: rootCs.fontWeight,
    },
    layout: {
      display: rootCs.display,
      gridTemplateColumns: rootCs.gridTemplateColumns,
      gap: rootCs.gap,
      padding: rootCs.padding,
      maxWidth: rootCs.maxWidth,
      borderRadius: rootCs.borderRadius,
    },
    cardStyles,
    buttonStyles,
  };
}

function collectSkeletonAndImages(el: Element): { skeletonHtml: string; images: string[] } {
  const imageSet = new Set<string>();
  const pushImage = (url: string | null) => {
    if (!url || imageSet.size >= 10) return;
    imageSet.add(url);
  };

  // Capture live computed background images & <img> sources
  const liveNodes = [el, ...Array.from(el.querySelectorAll('*'))];
  for (const node of liveNodes) {
    if (imageSet.size >= 10) break;
    if (node.tagName.toLowerCase() === 'img') {
      const img = node as HTMLImageElement;
      const src = img.currentSrc || img.getAttribute('src') || '';
      pushImage(resolveAbsoluteUrl(src));
      const srcset = img.getAttribute('srcset');
      if (srcset) {
        const first = srcset.split(',')[0]?.trim().split(/\s+/)[0];
        if (first) pushImage(resolveAbsoluteUrl(first));
      }
    }
    const bg = getComputedStyle(node).backgroundImage;
    if (bg && bg !== 'none' && bg.includes('url(')) {
      extractCssUrls(bg).forEach(pushImage);
    }
  }

  // Clone and sanitize skeleton HTML
  const clone = el.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('script, style, noscript, iframe, object, embed').forEach((n) => n.remove());

  // Strip huge inline SVG path payloads to keep skeleton compact
  clone.querySelectorAll('svg').forEach((svg) => {
    if ((svg.outerHTML ?? '').length > 600) {
      svg.innerHTML = '<!-- svg omitted -->';
    }
  });

  // Resolve real absolute URLs on cloned <img> and strip event handlers
  clone.querySelectorAll('*').forEach((node) => {
    if (node.tagName.toLowerCase() === 'img') {
      const src = node.getAttribute('src');
      if (src) {
        const abs = resolveAbsoluteUrl(src);
        if (abs) node.setAttribute('src', abs);
      }
      node.setAttribute('referrerpolicy', 'no-referrer');
    }
    for (const attr of Array.from(node.attributes)) {
      if (attr.name.toLowerCase().startsWith('on')) {
        node.removeAttribute(attr.name);
      }
    }
  });

  // Remove HTML comments
  const walker = document.createTreeWalker(clone, NodeFilter.SHOW_COMMENT);
  const comments: Comment[] = [];
  let c = walker.nextNode();
  while (c) {
    comments.push(c as Comment);
    c = walker.nextNode();
  }
  comments.forEach((n) => n.remove());

  const skeletonHtml = clone.outerHTML.replace(/\s{2,}/g, ' ').trim().slice(0, 12000);
  return { skeletonHtml, images: Array.from(imageSet) };
}

const HOVER_PROPS = ['transform', 'box-shadow', 'border-color', 'opacity', 'background-color', 'background', 'filter'];

function collectStylesheetRules(
  rules: CSSRuleList,
  keyframesOut: CapturedKeyframeRule[],
  hoverOut: CapturedHoverRule[],
  seenKeyframes: Set<string>,
  seenHover: Set<string>,
  parentSelector = ''
): void {
  for (const rule of Array.from(rules)) {
    // @keyframes
    if (typeof CSSKeyframesRule !== 'undefined' && rule instanceof CSSKeyframesRule) {
      if (!seenKeyframes.has(rule.name) && keyframesOut.length < 16) {
        seenKeyframes.add(rule.name);
        keyframesOut.push({
          name: rule.name,
          cssText: rule.cssText.slice(0, 900),
        });
      }
      continue;
    }

    // Standard style rule (including CSS nesting via rule.cssRules)
    if (typeof CSSStyleRule !== 'undefined' && rule instanceof CSSStyleRule) {
      const fullSelector = parentSelector
        ? rule.selectorText.includes('&')
          ? rule.selectorText.replace(/&/g, parentSelector)
          : `${parentSelector} ${rule.selectorText}`
        : rule.selectorText;

      if (fullSelector.includes(':hover') && hoverOut.length < 25) {
        const props: Record<string, string> = {};
        for (const prop of HOVER_PROPS) {
          const val = rule.style.getPropertyValue(prop);
          if (val && val.trim()) {
            props[prop] = val.trim();
          }
        }
        if (Object.keys(props).length > 0 && !seenHover.has(fullSelector)) {
          seenHover.add(fullSelector);
          hoverOut.push({ selector: fullSelector, properties: props });
        }
      }

      // Recurse into nested CSS rules if present
      const nestedRules = (rule as CSSStyleRule & { cssRules?: CSSRuleList }).cssRules;
      if (nestedRules && nestedRules.length > 0) {
        collectStylesheetRules(nestedRules, keyframesOut, hoverOut, seenKeyframes, seenHover, fullSelector);
      }
      continue;
    }

    // Grouping rules (@media, @supports, @layer, etc.)
    const groupRules = (rule as { cssRules?: CSSRuleList }).cssRules;
    if (groupRules && groupRules.length > 0) {
      collectStylesheetRules(groupRules, keyframesOut, hoverOut, seenKeyframes, seenHover, parentSelector);
    }
  }
}

function collectAnimations(el: Element): CapturedAnimationData {
  const webAnimations: CapturedWebAnimation[] = [];
  if (typeof el.getAnimations === 'function') {
    try {
      const active = el.getAnimations({ subtree: true });
      for (const anim of active.slice(0, 20)) {
        const effect = anim.effect as KeyframeEffect | null;
        const timing = effect?.getComputedTiming?.();
        const targetEl = effect?.target instanceof Element ? effect.target : el;
        const cssAnim = anim as CSSAnimation;
        let keyframes: Record<string, unknown>[] = [];
        try {
          if (effect && typeof effect.getKeyframes === 'function') {
            keyframes = effect.getKeyframes().slice(0, 6).map((kf) => ({ ...kf }));
          }
        } catch {
          keyframes = [];
        }
        webAnimations.push({
          target: buildShortSelector(targetEl),
          animationName: cssAnim.animationName || anim.id || 'animation',
          durationMs: typeof timing?.duration === 'number' ? timing.duration : 0,
          delayMs: typeof timing?.delay === 'number' ? timing.delay : 0,
          easing: timing?.easing || 'linear',
          iterations:
            timing?.iterations === Infinity
              ? 'infinite'
              : String(timing?.iterations ?? 1),
          keyframes,
        });
      }
    } catch {
      // ignore unsupported getAnimations options
    }
  }

  const transitions: CapturedTransition[] = [];
  const seenTransitions = new Set<string>();
  const scanNodes = [el, ...Array.from(el.querySelectorAll('*')).slice(0, 120)];
  for (const node of scanNodes) {
    const t = getComputedStyle(node).transition;
    if (!t || t === 'none' || /^all\s+0s\s+ease\s+0s$/i.test(t.trim()) || /^0s\b/.test(t.trim())) {
      continue;
    }
    // Skip default no-op transitions where every duration is 0s
    const parts = t.split(',').map((p) => p.trim());
    const hasNonZero = parts.some((p) => {
      const durMatch = p.match(/\s([\d.]+)(ms|s)\b/);
      return durMatch ? parseFloat(durMatch[1]) > 0 : false;
    });
    if (!hasNonZero) continue;

    const sig = `${buildShortSelector(node)}=>${t}`;
    if (!seenTransitions.has(sig) && transitions.length < 25) {
      seenTransitions.add(sig);
      transitions.push({ target: buildShortSelector(node), transition: t });
    }
  }

  const keyframes: CapturedKeyframeRule[] = [];
  const hoverRules: CapturedHoverRule[] = [];
  const seenKeyframes = new Set<string>();
  const seenHover = new Set<string>();

  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const rules = sheet.cssRules;
      if (rules) {
        collectStylesheetRules(rules, keyframes, hoverRules, seenKeyframes, seenHover);
      }
    } catch {
      // Cross-origin stylesheet without CORS headers — safely skip
    }
  }

  return {
    webAnimations,
    transitions,
    keyframes,
    hoverRules,
  };
}

export function extractBlockData(
  el: Element,
  captureMotion: boolean
): Omit<CapturedBlockData, 'screenshots'> {
  const rawRect = el.getBoundingClientRect();
  return {
    id: `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    sourceUrl: location.href,
    sourceTitle: document.title || '',
    tagName: el.tagName.toLowerCase(),
    selector: buildShortSelector(el),
    rect: {
      x: Math.max(0, rawRect.left),
      y: Math.max(0, rawRect.top),
      width: Math.max(1, rawRect.width),
      height: Math.max(1, rawRect.height),
      dpr: window.devicePixelRatio || 1,
    },
    captureMotion,
    ...collectSkeletonAndImages(el),
    styles: collectStyleSnapshot(el),
    animations: collectAnimations(el),
    capturedAt: Date.now(),
  };
}
