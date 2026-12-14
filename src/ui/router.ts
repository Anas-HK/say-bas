import { clear } from './dom';

export type Cleanup = () => void;
export type Screen = (root: HTMLElement, params: URLSearchParams) => Cleanup | void | Promise<Cleanup | void>;

/** Hash router (#/path?x=1). Works on GitHub Pages under any sub-path and offline. */
export class Router {
  private cleanup: Cleanup | null = null;
  private seq = 0;

  constructor(
    private readonly root: HTMLElement,
    private readonly routes: Record<string, Screen>,
    private readonly titles: Record<string, string>,
    private readonly guard: (path: string) => string | null = () => null,
  ) {
    window.addEventListener('hashchange', () => void this.render());
  }

  static parse(hash: string): { path: string; params: URLSearchParams } {
    const raw = hash.replace(/^#/, '') || '/';
    const [path, query = ''] = raw.split('?');
    return { path: path || '/', params: new URLSearchParams(query) };
  }

  async render(): Promise<void> {
    const seq = ++this.seq;
    const { path, params } = Router.parse(location.hash);
    const redirect = this.guard(path);
    if (redirect && redirect !== path) {
      location.replace(`#${redirect}`);
      return;
    }
    this.cleanup?.();
    this.cleanup = null;
    clear(this.root);
    const screen = this.routes[path] ?? this.routes['/'];
    document.title = `${this.titles[path] ?? 'Say Bas'} · Say Bas`;
    let out: Cleanup | void;
    try {
      out = await screen(this.root, params);
    } catch (err) {
      // Never leave a blank screen (e.g. storage blocked in a private window).
      console.error(err);
      if (seq !== this.seq) return;
      clear(this.root);
      const h1 = document.createElement('h1');
      h1.tabIndex = -1;
      h1.textContent = 'Something went wrong';
      const p = document.createElement('p');
      p.className = 'lead';
      p.textContent = 'This screen could not open. If you are in a private window, try a normal window, where Say Bas can save your cups.';
      const a = document.createElement('a');
      a.href = '#/';
      a.className = 'btn btn-secondary';
      a.textContent = 'Home';
      this.root.append(h1, p, a);
      h1.focus();
      return;
    }
    if (seq !== this.seq) {
      if (typeof out === 'function') out();
      return;
    }
    this.cleanup = typeof out === 'function' ? out : null;
    window.scrollTo(0, 0);
    // Move focus to the screen heading so screen readers announce the new screen.
    const heading = this.root.querySelector<HTMLElement>('h1');
    heading?.focus({ preventScroll: true });
  }
}
