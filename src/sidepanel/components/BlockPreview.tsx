import { useEffect, useRef, useState } from 'react';
import { Check, Code2, Copy, Download, Eye, Monitor, Smartphone } from 'lucide-react';
import { createZipBlob, dataUrlToBytes } from '../../shared/zip';
import type { GeneratedBlockResult } from '../../shared/types';
import { triggerFileDownload } from '../helpers';

interface BlockPreviewProps {
  block: GeneratedBlockResult;
  designPrompt?: string;
  previewImage?: string;
}

export function BlockPreview({ block, designPrompt, previewImage }: BlockPreviewProps) {
  const [view, setView] = useState<'preview' | 'code'>('preview');
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [copied, setCopied] = useState(false);
  const [naturalHeight, setNaturalHeight] = useState(420);
  const [containerWidth, setContainerWidth] = useState(360);
  const [sandboxReady, setSandboxReady] = useState(false);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const frameWrapRef = useRef<HTMLDivElement | null>(null);

  const targetWidth = viewport === 'desktop' ? 1280 : 390;
  const scale = Math.min(1, Math.max(0.2, containerWidth / targetWidth));
  const scaledHeight = Math.max(180, Math.ceil(naturalHeight * scale));

  // Track available width inside Side Panel for crisp responsive scaling
  useEffect(() => {
    const el = frameWrapRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setContainerWidth(w);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [view]);

  // Listen to height and readiness messages from sandboxed iframe
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
      const data = event.data as { type?: string; height?: number } | undefined;
      if (!data) return;
      if (data.type === 'SANDBOX_READY') {
        setSandboxReady(true);
      } else if (data.type === 'PREVIEW_HEIGHT' && typeof data.height === 'number') {
        setNaturalHeight(Math.max(160, Math.min(3000, Math.ceil(data.height))));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Push block HTML into preview-sandbox.html whenever ready, HTML or viewport changes
  useEffect(() => {
    if (view !== 'preview' || !sandboxReady || !iframeRef.current?.contentWindow) return;
    iframeRef.current.contentWindow.postMessage(
      {
        type: 'RENDER_BLOCK',
        html: block.html,
        viewportWidth: targetWidth,
      },
      '*'
    );
  }, [view, sandboxReady, block.html, targetWidth]);

  const handleCopy = () => {
    navigator.clipboard?.writeText(block.html).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const handleDownloadZip = () => {
    const safeName = (block.name || 'block')
      .toLowerCase()
      .replace(/[^a-z0-9а-яё_-]+/gi, '-')
      .replace(/^-+|-+$/g, '') || 'block';

    const files: Array<{ name: string; content: string | Uint8Array }> = [
      { name: 'block.html', content: block.html },
      { name: 'fields.json', content: JSON.stringify(block.fields, null, 2) },
    ];

    if (designPrompt) {
      files.push({ name: 'design-prompt.md', content: designPrompt });
    }
    if (previewImage) {
      const imgBytes = dataUrlToBytes(previewImage);
      if (imgBytes) {
        files.push({ name: 'preview.jpg', content: imgBytes });
      }
    }

    const blob = createZipBlob(files);
    triggerFileDownload(`${safeName}.zip`, blob);
  };

  return (
    <div className="sr-card overflow-hidden">
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b"
        style={{ borderColor: 'var(--border)', background: 'var(--surface-alt)' }}
      >
        <div className="inline-flex rounded-md p-0.5 border" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
          <button
            type="button"
            onClick={() => setView('preview')}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11.5px] font-medium rounded"
            style={
              view === 'preview'
                ? { background: 'var(--accent)', color: '#fff' }
                : { color: 'var(--muted)' }
            }
          >
            <Eye size={12} aria-hidden="true" />
            Превью
          </button>
          <button
            type="button"
            onClick={() => setView('code')}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11.5px] font-medium rounded"
            style={
              view === 'code'
                ? { background: 'var(--accent)', color: '#fff' }
                : { color: 'var(--muted)' }
            }
          >
            <Code2 size={12} aria-hidden="true" />
            Код
          </button>
        </div>

        {view === 'preview' && (
          <div className="inline-flex rounded-md p-0.5 border" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
            <button
              type="button"
              onClick={() => setViewport('desktop')}
              title="Desktop 1280px"
              aria-label="Режим Desktop 1280px"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11.5px] font-medium rounded"
              style={
                viewport === 'desktop'
                  ? { background: 'var(--ink)', color: 'var(--surface)' }
                  : { color: 'var(--muted)' }
              }
            >
              <Monitor size={12} aria-hidden="true" />
              1280
            </button>
            <button
              type="button"
              onClick={() => setViewport('mobile')}
              title="Mobile 390px"
              aria-label="Режим Mobile 390px"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11.5px] font-medium rounded"
              style={
                viewport === 'mobile'
                  ? { background: 'var(--ink)', color: 'var(--surface)' }
                  : { color: 'var(--muted)' }
              }
            >
              <Smartphone size={12} aria-hidden="true" />
              390
            </button>
          </div>
        )}
      </div>

      {view === 'preview' ? (
        <div
          ref={frameWrapRef}
          className="relative w-full overflow-hidden"
          style={{
            height: `${scaledHeight}px`,
            background: 'var(--surface-alt)',
          }}
        >
          <iframe
            ref={iframeRef}
            title="Песочница превью блока"
            src={chrome.runtime.getURL('preview-sandbox.html')}
            sandbox="allow-scripts"
            style={{
              width: `${targetWidth}px`,
              height: `${naturalHeight}px`,
              border: 'none',
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
              display: 'block',
            }}
          />
        </div>
      ) : (
        <pre
          className="p-3 text-[11px] leading-relaxed overflow-auto max-h-80 m-0"
          style={{ background: 'var(--bg)', color: 'var(--ink)' }}
        >
          <code>{block.html}</code>
        </pre>
      )}

      <div
        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-t"
        style={{ borderColor: 'var(--border)' }}
      >
        <div className="text-[11px]" style={{ color: 'var(--muted)' }}>
          Полей: {Object.keys(block.fields.ru).length} RU / {Object.keys(block.fields.uz).length} UZ
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={handleCopy} className="sr-btn-secondary !py-1.5 !px-2.5 !text-[11.5px]">
            {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
            {copied ? 'Скопировано' : 'Копировать код'}
          </button>
          <button type="button" onClick={handleDownloadZip} className="sr-btn-secondary !py-1.5 !px-2.5 !text-[11.5px]">
            <Download size={12} aria-hidden="true" />
            ZIP
          </button>
        </div>
      </div>
    </div>
  );
}
