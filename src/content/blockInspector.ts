import { extractBlockData } from './blockCapture';
import type { CapturedBlockData } from '../shared/types';

const HOST_ID = 'siteray-inspector-root';
const MICRO_MOVE_LOCK_PX = 12;

const INSPECTOR_CSS = `
  :host {
    all: initial;
    position: fixed;
    inset: 0;
    z-index: 2147483647;
    pointer-events: none;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }

  .sr-box {
    position: fixed;
    border: 2px solid #c84b31;
    background: rgba(200, 75, 49, 0.11);
    border-radius: 4px;
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.45) inset;
    pointer-events: none;
    transition: top 70ms ease, left 70ms ease, width 70ms ease, height 70ms ease;
  }

  .sr-badge {
    position: fixed;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px;
    border-radius: 6px;
    background: #18181b;
    color: #f4f4f5;
    border: 1px solid #3f3f46;
    font-size: 11px;
    font-weight: 600;
    line-height: 1.2;
    white-space: nowrap;
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.28);
    pointer-events: none;
  }

  .sr-hint {
    position: fixed;
    bottom: 16px;
    left: 50%;
    transform: translateX(-50%);
    padding: 7px 14px;
    border-radius: 999px;
    background: #18181b;
    color: #f4f4f5;
    border: 1px solid #3f3f46;
    font-size: 12px;
    font-weight: 500;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.32);
    pointer-events: none;
  }
`;

function waitNextFrames(count = 2): Promise<void> {
  return new Promise((resolve) => {
    let remaining = count;
    const step = () => {
      remaining--;
      if (remaining <= 0) {
        resolve();
      } else {
        requestAnimationFrame(step);
      }
    };
    requestAnimationFrame(step);
  });
}

export class BlockInspectorController {
  private active = false;
  private captureMotion = false;
  private host: HTMLDivElement | null = null;
  private boxEl: HTMLDivElement | null = null;
  private badgeEl: HTMLDivElement | null = null;
  private hintEl: HTMLDivElement | null = null;

  private currentEl: Element | null = null;
  private childStack: Element[] = [];
  private navLockPoint: { x: number; y: number } | null = null;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private onStateChange?: (active: boolean) => void;

  constructor(onStateChange?: (active: boolean) => void) {
    this.onStateChange = onStateChange;
  }

  isActive(): boolean {
    return this.active;
  }

  start(captureMotion = false): void {
    if (this.active) {
      this.captureMotion = captureMotion;
      this.updateHintText();
      return;
    }

    this.active = true;
    this.captureMotion = captureMotion;
    this.currentEl = null;
    this.childStack = [];
    this.navLockPoint = null;
    this.onStateChange?.(true);

    this.mountOverlay();

    document.addEventListener('mousemove', this.handleMouseMove, true);
    document.addEventListener('click', this.handleClick, true);
    document.addEventListener('keydown', this.handleKeyDown, true);
    document.addEventListener('wheel', this.handleWheel, { capture: true, passive: false });
    window.addEventListener('scroll', this.handleScrollResize, true);
    window.addEventListener('resize', this.handleScrollResize, true);
  }

  stop(notifyBackground = false): void {
    if (!this.active) return;
    this.active = false;
    this.currentEl = null;
    this.childStack = [];
    this.navLockPoint = null;

    document.removeEventListener('mousemove', this.handleMouseMove, true);
    document.removeEventListener('click', this.handleClick, true);
    document.removeEventListener('keydown', this.handleKeyDown, true);
    document.removeEventListener('wheel', this.handleWheel, { capture: true });
    window.removeEventListener('scroll', this.handleScrollResize, true);
    window.removeEventListener('resize', this.handleScrollResize, true);

    if (this.host) {
      this.host.remove();
      this.host = null;
      this.boxEl = null;
      this.badgeEl = null;
      this.hintEl = null;
    }

    this.onStateChange?.(false);
    if (notifyBackground) {
      chrome.runtime.sendMessage({ type: 'INSPECTOR_CANCELLED' }).catch(() => {});
    }
  }

  private mountOverlay(): void {
    if (this.host?.isConnected) return;
    const host = document.createElement('div');
    host.id = HOST_ID;
    host.setAttribute('data-siteray-ui', 'inspector');
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = INSPECTOR_CSS;

    const box = document.createElement('div');
    box.className = 'sr-box';
    box.style.display = 'none';

    const badge = document.createElement('div');
    badge.className = 'sr-badge';
    badge.style.display = 'none';

    const hint = document.createElement('div');
    hint.className = 'sr-hint';

    shadow.append(style, box, badge, hint);
    document.documentElement.appendChild(host);

    this.host = host;
    this.boxEl = box;
    this.badgeEl = badge;
    this.hintEl = hint;
    this.updateHintText();
  }

  private updateHintText(): void {
    if (!this.hintEl) return;
    this.hintEl.textContent = `Клик: захватить блок${this.captureMotion ? ' (3 кадра)' : ''} · ArrowUp/Down или Alt+колесо: уровень · Esc: отмена`;
  }

  private updateOverlay(el: Element): void {
    if (!this.boxEl || !this.badgeEl) return;
    const rect = el.getBoundingClientRect();
    this.boxEl.style.display = 'block';
    this.boxEl.style.left = `${Math.round(rect.left)}px`;
    this.boxEl.style.top = `${Math.round(rect.top)}px`;
    this.boxEl.style.width = `${Math.round(rect.width)}px`;
    this.boxEl.style.height = `${Math.round(rect.height)}px`;

    const tag = el.tagName.toLowerCase();
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    this.badgeEl.textContent = `${tag} · ${w}×${h}px`;
    this.badgeEl.style.display = 'inline-flex';

    const badgeTop = rect.top >= 28 ? rect.top - 26 : Math.min(window.innerHeight - 28, rect.top + 6);
    const badgeLeft = Math.max(8, Math.min(rect.left, window.innerWidth - 180));
    this.badgeEl.style.top = `${Math.round(badgeTop)}px`;
    this.badgeEl.style.left = `${Math.round(badgeLeft)}px`;
  }

  private selectElementFromPoint(x: number, y: number): Element | null {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    if (el === this.host || el.closest('#siteray-inspector-root, #siteray-selection-root')) {
      return null;
    }
    if (el === document.documentElement || el === document.body) {
      return null;
    }
    return el;
  }

  private stepUp(): void {
    if (!this.currentEl) return;
    const parent = this.currentEl.parentElement;
    if (!parent || parent === document.documentElement || parent === document.body) return;
    this.childStack.push(this.currentEl);
    this.currentEl = parent;
    this.navLockPoint = { x: this.lastMouseX, y: this.lastMouseY };
    this.updateOverlay(parent);
  }

  private stepDown(): void {
    if (!this.currentEl) return;
    if (this.childStack.length > 0) {
      const next = this.childStack.pop()!;
      if (next.isConnected) {
        this.currentEl = next;
        this.navLockPoint = { x: this.lastMouseX, y: this.lastMouseY };
        this.updateOverlay(next);
        return;
      }
    }
    const firstChild = Array.from(this.currentEl.children).find((ch) => {
      const r = ch.getBoundingClientRect();
      return r.width > 8 && r.height > 8;
    });
    if (firstChild) {
      this.currentEl = firstChild;
      this.navLockPoint = { x: this.lastMouseX, y: this.lastMouseY };
      this.updateOverlay(firstChild);
    }
  }

  private handleMouseMove = (e: MouseEvent): void => {
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;

    // Prevent micro hand movement from resetting ArrowUp/Down or Alt+Wheel choice
    if (this.navLockPoint) {
      const dist = Math.hypot(e.clientX - this.navLockPoint.x, e.clientY - this.navLockPoint.y);
      if (dist < MICRO_MOVE_LOCK_PX) {
        return;
      }
      this.navLockPoint = null;
      this.childStack = [];
    }

    const target = this.selectElementFromPoint(e.clientX, e.clientY);
    if (!target || target === this.currentEl) return;
    this.currentEl = target;
    this.updateOverlay(target);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (!this.active) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.stop(true);
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      this.stepUp();
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      this.stepDown();
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    if (!this.active || !e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.deltaY < 0) {
      this.stepUp();
    } else if (e.deltaY > 0) {
      this.stepDown();
    }
  };

  private handleScrollResize = (): void => {
    if (this.currentEl && this.currentEl.isConnected) {
      this.updateOverlay(this.currentEl);
    }
  };

  private handleClick = (e: MouseEvent): void => {
    if (!this.active) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    const target = this.currentEl || this.selectElementFromPoint(e.clientX, e.clientY);
    if (!target) {
      this.stop(true);
      return;
    }

    const captureMotion = this.captureMotion;
    void this.captureAndFinish(target, captureMotion);
  };

  private async captureAndFinish(target: Element, captureMotion: boolean): Promise<void> {
    // Hide overlay completely before taking screenshot(s) so borders do not bleed into crops
    if (this.host) {
      this.host.style.visibility = 'hidden';
    }

    // Ensure the target block sits cleanly inside viewport if it's taller or slightly scrolled out
    const rectBefore = target.getBoundingClientRect();
    if (rectBefore.top < 0 || rectBefore.top > window.innerHeight - 60) {
      target.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'start' });
    }

    await waitNextFrames(2);

    const partialData = extractBlockData(target, captureMotion);
    this.stop(false);

    try {
      const shotRes = (await chrome.runtime.sendMessage({
        type: 'CAPTURE_BLOCK_SCREENSHOT',
        rect: partialData.rect,
        captureMotion,
      })) as { ok?: boolean; screenshots?: string[]; error?: string };

      const screenshots = shotRes?.ok && Array.isArray(shotRes.screenshots) ? shotRes.screenshots : [];
      const fullBlock: CapturedBlockData = {
        ...partialData,
        screenshots,
      };

      await chrome.runtime.sendMessage({
        type: 'BLOCK_CAPTURED_FROM_PAGE',
        block: fullBlock,
      });
    } catch {
      const fullBlock: CapturedBlockData = {
        ...partialData,
        screenshots: [],
      };
      chrome.runtime
        .sendMessage({
          type: 'BLOCK_CAPTURED_FROM_PAGE',
          block: fullBlock,
        })
        .catch(() => {});
    }
  }
}
