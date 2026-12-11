/**
 * Rückmeldungen: Protokoll (letzte Fehler im Browser und fehlgeschlagene Anfragen), Kontext der Ansicht und
 * Bildschirmfoto. Alles bleibt im Browser, bis der Meldende es ausdrücklich mitschickt.
 */

export interface LogEntry { t: string; level: 'error' | 'warn' | 'api'; message: string }

const MAX = 50;
const entries: LogEntry[] = [];
const text = (v: unknown): string => {
  if (v instanceof Error) return `${v.name}: ${v.message}${v.stack ? `\n${v.stack.split('\n').slice(1, 6).join('\n')}` : ''}`;
  if (typeof v === 'string') return v;
  try { return JSON.stringify(v); } catch { return String(v); }
};

export function logEntry(level: LogEntry['level'], message: string): void {
  entries.push({ t: new Date().toISOString(), level, message: message.slice(0, 2000) });
  if (entries.length > MAX) entries.splice(0, entries.length - MAX);
}
export const logEntries = (): LogEntry[] => [...entries];

let installed = false;
/** Einmal beim Start: Fehler und Warnungen der Konsole sowie unbehandelte Fehler mitschreiben. */
export function installLogCapture(): void {
  if (installed) return;
  installed = true;
  for (const level of ['error', 'warn'] as const) {
    const orig = console[level].bind(console);
    console[level] = (...args: unknown[]) => { logEntry(level, args.map(text).join(' ')); orig(...args); };
  }
  window.addEventListener('error', (e) => logEntry('error', e.error ? text(e.error) : `${e.message} (${e.filename}:${e.lineno})`));
  window.addEventListener('unhandledrejection', (e) => logEntry('error', `Unbehandelt: ${text(e.reason)}`));
}

// ---------------------------------------------------------------------------------------------
// Kontext der Ansicht
// ---------------------------------------------------------------------------------------------

export interface ViewContext {
  address: string; page: string; project: string | null; viewport: string; zoom: number; theme: 'hell' | 'dunkel';
  browser: string; platform: string; language: string; version: string | null; time: string;
}

function browserName(): { browser: string; platform: string } {
  const nav = navigator as Navigator & { userAgentData?: { brands: { brand: string; version: string }[]; platform: string } };
  const brand = nav.userAgentData?.brands.find((b) => !/Not.?A.?Brand|Chromium/i.test(b.brand)) ?? nav.userAgentData?.brands.find((b) => /Chromium/.test(b.brand));
  if (brand) return { browser: `${brand.brand} ${brand.version}`, platform: nav.userAgentData!.platform };
  const ua = navigator.userAgent;
  const m = /(Firefox|Edg|Chrome|Version)\/([\d.]+)/.exec(ua);
  const name = m ? (m[1] === 'Version' ? 'Safari' : m[1] === 'Edg' ? 'Edge' : m[1]) : 'Browser';
  return { browser: m ? `${name} ${m[2]!.split('.')[0]}` : ua.slice(0, 80), platform: /Mac/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '' };
}

export function viewContext(project: string | null, version: string | null): ViewContext {
  return {
    address: location.hash || '#/', page: document.title.replace(/ – Anemo$/, ''), project,
    viewport: `${innerWidth}×${innerHeight}`, zoom: Math.round(devicePixelRatio * 100) / 100,
    theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dunkel' : 'hell', ...browserName(),
    language: navigator.language, version, time: new Date().toISOString(),
  };
}

export function describeContext(c: ViewContext): string {
  return [c.project ? `Projekt ${c.project}` : null, `Seite „${c.page}“`, `Fenster ${c.viewport}`, `Zoom ${Math.round(c.zoom * 100)} %`,
    `Darstellung ${c.theme}`, c.browser, c.version ? `Anemo ${c.version}` : null].filter(Boolean).join(', ');
}

// ---------------------------------------------------------------------------------------------
// Bildschirmfoto der Ansicht (ohne Zusatzbibliothek): Die Seite wird samt Stilen in ein SVG mit foreignObject kopiert
// und in ein Canvas gezeichnet. Bilder werden eingebettet, Formularwerte und Scrollpositionen übernommen.
// ---------------------------------------------------------------------------------------------

function collectCss(): string {
  const out: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    try { for (const r of Array.from(sheet.cssRules)) if (!(r instanceof CSSFontFaceRule)) out.push(r.cssText); } catch { /* fremde Stylesheets */ }
  }
  return out.join('\n');
}

function imageData(img: HTMLImageElement): string | null {
  try {
    if (!img.complete || !img.naturalWidth) return null;
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d')!.drawImage(img, 0, 0);
    return c.toDataURL('image/png');
  } catch { return null; }
}

/** Zustand übertragen, den cloneNode nicht kopiert: Eingaben, Canvas, Bilder, Scrollpositionen. */
function syncState(src: Element, dst: Element): void {
  const a = [src, ...Array.from(src.querySelectorAll('*'))];
  const b = [dst, ...Array.from(dst.querySelectorAll('*'))];
  let images = 0;
  for (let i = 0; i < a.length; i++) {
    const s = a[i]!, d = b[i] as HTMLElement | undefined;
    if (!d) break;
    if (s.closest('[data-feedback-exclude]') === s) { d.setAttribute('style', `${d.getAttribute('style') ?? ''};visibility:hidden`); continue; }
    if (s instanceof HTMLInputElement) {
      if (s.type === 'checkbox' || s.type === 'radio') { if (s.checked) d.setAttribute('checked', ''); else d.removeAttribute('checked'); }
      else if (s.type !== 'password' && s.type !== 'file') d.setAttribute('value', s.value);
    } else if (s instanceof HTMLTextAreaElement) d.textContent = s.value;
    else if (s instanceof HTMLSelectElement) Array.from((d as HTMLSelectElement).options).forEach((o, j) => { if (j === s.selectedIndex) o.setAttribute('selected', ''); else o.removeAttribute('selected'); });
    else if (s instanceof HTMLCanvasElement) {
      try { const img = document.createElement('img'); img.src = s.toDataURL(); img.setAttribute('style', d.getAttribute('style') ?? ''); img.className = s.className; img.width = s.clientWidth; img.height = s.clientHeight; d.replaceWith(img); } catch { /* nicht lesbar */ }
    } else if (s instanceof HTMLImageElement && !s.src.startsWith('data:') && images++ < 60) {
      const data = imageData(s);
      if (data) d.setAttribute('src', data); else d.removeAttribute('src');
      d.removeAttribute('srcset');
    }
    // gescrollte Bereiche: Inhalt verschieben, damit das Foto zeigt, was zu sehen war
    if ((s.scrollTop || s.scrollLeft) && d.children.length) {
      d.style.overflow = 'hidden';
      for (const ch of Array.from(d.children) as HTMLElement[]) ch.style.translate = `${-s.scrollLeft}px ${-s.scrollTop}px`;
    }
  }
}

/** Foto des sichtbaren Fensters als JPEG-data:-URL; null, wenn der Browser es nicht erlaubt (dann „Fenster aufnehmen“). */
export async function snapshotView(): Promise<string | null> {
  try {
    const root = document.getElementById('root') ?? document.body;
    const w = innerWidth, h = innerHeight;
    const clone = root.cloneNode(true) as HTMLElement;
    syncState(root, clone);
    for (const s of Array.from(clone.querySelectorAll('script, iframe, video, audio'))) s.remove();
    const body = getComputedStyle(document.body);
    const wrap = document.createElement('div');
    wrap.setAttribute('style', `width:${w}px;height:${h}px;overflow:hidden;margin:0;background:${body.backgroundColor};color:${body.color};font:${body.font}`);
    const style = document.createElement('style');
    // html/body-Regeln gelten im Foto für den Rahmen
    style.textContent = collectCss().replace(/(^|[\s,}])(html|body)(?=[\s,.:[{#])/g, '$1.fb-root');
    wrap.className = 'fb-root';
    wrap.append(style, clone);
    const xhtml = new XMLSerializer().serializeToString(wrap);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="100%" height="100%">${xhtml}</foreignObject></svg>`;
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await img.decode();
    return draw(img, w, h);
  } catch (e) {
    console.info('Bildschirmfoto der Ansicht nicht möglich', e);
    return null;
  }
}

function draw(src: CanvasImageSource, w: number, h: number, scale = Math.min(2, devicePixelRatio || 1)): string {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.drawImage(src, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.88);
}

/** Echtes Bildschirmfoto über die Bildschirmfreigabe des Browsers (fragt nach; zeigt genau, was zu sehen ist). */
export async function captureScreen(): Promise<string> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'browser' }, audio: false, preferCurrentTab: true } as DisplayMediaStreamOptions);
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    // erstes Bild abwarten (die Freigabeleiste verschwindet erst kurz danach)
    await new Promise((r) => setTimeout(r, 300));
    return draw(video, video.videoWidth, video.videoHeight, 1);
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

/** Bild aus Datei oder Zwischenablage als data:-URL (große Bilder verkleinert). */
export async function imageFromFile(file: Blob): Promise<string> {
  const url = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
  const img = new Image();
  img.src = url;
  await img.decode();
  const k = Math.min(1, 2560 / Math.max(img.naturalWidth, img.naturalHeight));
  return k < 1 || file.size > 3_000_000 || !/^image\/(png|jpeg|webp)$/.test(file.type) ? draw(img, Math.round(img.naturalWidth * k), Math.round(img.naturalHeight * k), 1) : url;
}
