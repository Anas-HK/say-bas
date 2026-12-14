type Child = Node | string | number | null | undefined | false;
export type { Child };
type Attrs = Record<string, unknown> & {
  class?: string;
  text?: string;
  html?: never;
  on?: Partial<Record<keyof HTMLElementEventMap, (e: Event) => void>>;
};

/** Small element builder. Text is always set as text (never HTML), so user input cannot inject markup. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'text') el.textContent = String(v);
    else if (k === 'on') {
      for (const [ev, fn] of Object.entries(v as Record<string, EventListener>)) el.addEventListener(ev, fn);
    } else if (k in el && typeof v !== 'string') {
      (el as unknown as Record<string, unknown>)[k] = v;
    } else {
      el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'number' ? String(c) : c);
  }
  return el;
}

export function clear(el: Element): void {
  while (el.firstChild) el.firstChild.remove();
}

const timers: Record<string, number> = {};

/** Speaks through the screen reader via the live regions in index.html. */
export function announce(text: string, assertive = false): void {
  const id = assertive ? 'announcer-assertive' : 'announcer';
  const region = document.getElementById(id);
  if (!region) return;
  // Clearing first makes screen readers repeat identical messages. One timer per region, so a
  // polite message can never cancel a pending urgent one.
  region.textContent = '';
  window.clearTimeout(timers[id]);
  timers[id] = window.setTimeout(() => {
    region.textContent = text;
  }, 60);
}

export function button(label: string, onClick: () => void, opts: { class?: string; aria?: string; id?: string } = {}): HTMLButtonElement {
  return h('button', { type: 'button', class: opts.class ?? 'btn', 'aria-label': opts.aria, id: opts.id, on: { click: () => onClick() } }, label);
}

export function link(label: string, href: string, cls = 'btn btn-secondary'): HTMLAnchorElement {
  return h('a', { href, class: cls }, label);
}

export function screenHeader(title: string, back: string | null = '#/'): HTMLElement {
  return h(
    'div',
    { class: 'screen-head' },
    back ? h('a', { href: back, class: 'back', 'aria-label': 'Back' }, h('span', { 'aria-hidden': 'true' }, '←'), ' Back') : null,
    h('h1', { tabindex: '-1' }, title),
  );
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function fmt(n: number | null | undefined, digits = 2, unit = ''): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  return `${n.toFixed(digits)}${unit}`;
}
