/*
Purpose: Lightweight DOM enhancements for Orca Neat SQLite:
  1. Narrow-container sticky column downgrade protection via ResizeObserver.
  2. Idle scrollbar reveal while scrolling via keyboard or wheel.
*/

const ROW_NUMBER_WIDTH = 48;
const NARROW_VIEWPORT_WIDTH = 520;
const NARROW_STICKY_RATIO = 0.45;
const NARROW_ROW_NUMBER_ONLY_WIDTH = 300;
const SCROLL_IDLE_MS = 700;

export function initOrcaEnhancements(root: HTMLElement): () => void {
  const scrollTimers = new WeakMap<Element, number>();
  let observedViewport: HTMLElement | null = null;
  let observedGrid: HTMLTableElement | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let lastGridRef: WeakRef<HTMLTableElement> | null = null;

  function updateNarrowStickyGuard(viewport: HTMLElement | null): void {
    if (!viewport) return;
    const width = viewport.clientWidth || viewport.getBoundingClientRect().width;
    if (width <= 0) return;

    const grid = viewport.querySelector<HTMLTableElement>('table.data-grid');
    let pinnedWidth = 0;
    if (grid) {
      grid.querySelectorAll<HTMLTableCellElement>('thead th.pinned').forEach(th => {
        pinnedWidth += Number.parseFloat(th.style.width) || th.getBoundingClientRect().width;
      });
    }

    const totalSticky = ROW_NUMBER_WIDTH + pinnedWidth;
    const shouldDisable =
      width < NARROW_ROW_NUMBER_ONLY_WIDTH ||
      (pinnedWidth > 0 && (width < NARROW_VIEWPORT_WIDTH || totalSticky > width * NARROW_STICKY_RATIO));

    viewport.classList.toggle('neat-narrow-no-sticky', shouldDisable);
  }

  function ensureViewportObserver(viewport: HTMLElement): void {
    if (observedViewport === viewport) return;
    if (resizeObserver && observedViewport) {
      resizeObserver.unobserve(observedViewport);
    }
    observedViewport = viewport;
    if (typeof ResizeObserver !== 'undefined') {
      if (!resizeObserver) {
        resizeObserver = new ResizeObserver(() => {
          updateNarrowStickyGuard(observedViewport);
        });
      }
      resizeObserver.observe(viewport);
    }
    updateNarrowStickyGuard(viewport);
  }

  function syncGrid(): void {
    const viewport = root.querySelector<HTMLElement>('.viewport');
    if (!viewport) return;
    ensureViewportObserver(viewport);

    const grid = viewport.querySelector<HTMLTableElement>('table.data-grid');
    if (!grid) {
      observedGrid = null;
      lastGridRef = null;
      updateNarrowStickyGuard(viewport);
      return;
    }

    const previousGrid = lastGridRef?.deref() ?? null;
    if (grid !== previousGrid || grid !== observedGrid) {
      observedGrid = grid;
      lastGridRef = new WeakRef(grid);
      updateNarrowStickyGuard(viewport);
    }
  }

  // Reveal 4px scrollbar briefly while scrolling via keyboard or wheel.
  const onScroll = (event: Event): void => {
    const el = event.target;
    if (!(el instanceof HTMLElement)) return;
    el.dataset.scrolling = 'true';
    const existing = scrollTimers.get(el);
    if (existing !== undefined) window.clearTimeout(existing);
    const timer = window.setTimeout(() => {
      delete el.dataset.scrolling;
      scrollTimers.delete(el);
    }, SCROLL_IDLE_MS);
    scrollTimers.set(el, timer);
  };

  const onWindowResize = (): void => {
    updateNarrowStickyGuard(observedViewport);
  };

  syncGrid();

  const observer = new MutationObserver(() => {
    syncGrid();
  });
  observer.observe(root, { childList: true, subtree: true });

  root.addEventListener('scroll', onScroll, { capture: true, passive: true });
  window.addEventListener('resize', onWindowResize);

  return () => {
    observer.disconnect();
    resizeObserver?.disconnect();
    root.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', onWindowResize);
  };
}
