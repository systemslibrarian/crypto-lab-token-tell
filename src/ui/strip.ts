/**
 * The exhibit strip: the marked section, the address bar and the sticky offset.
 *
 * The strip itself is markup in index.html, so it is complete at first paint and nothing
 * moves when this file runs. It lists every exhibit at both depths. A cell whose act the
 * short route hides is still an ordinary anchor; `openHashDepth` in main.ts answers it by
 * opening the full lab at that act, so every cell reaches its act at either depth.
 *
 * The mark follows the reader rather than the other way round, and the address bar follows
 * the mark: the section on screen is written back into the URL as it changes, so the link
 * a presenter copies is a link to what the audience is looking at.
 */

import { onModeChange } from './mode.ts';

interface Exhibit {
  readonly id: string;
  readonly link: HTMLAnchorElement;
}

/** The marked exhibit. The address bar is written only when this changes. */
let currentExhibitId = '';

/**
 * Whether the reader has moved the page themselves yet. The address bar follows the mark,
 * but only once there is a reader to follow: a mark that moves while the panels below are
 * still being built is the document growing, not a reader arriving, and writing a hash
 * then would overwrite the section a deep link had just asked for with one it is passing
 * through on the way.
 */
let hasScrolled = false;

/**
 * The line an incoming section has to cross to count as arrived. Cached because the answer
 * is recomputed on every animation frame a scroll produces, and a `getComputedStyle` there
 * costs a style recalculation per frame; it only moves when the sticky top bar does, which
 * is exactly when `publishHeight` runs.
 */
let arrivalLine = 0;

/**
 * The shared site header sticks to the top of the window. Its measured height becomes a
 * custom property so the page's scroll padding can clear it, rather than a guessed constant
 * that is wrong the moment the header grows a touch-sized button.
 */
function publishHeight(): void {
  const root = document.documentElement;
  const barHeight = document.querySelector('.cl-topbar')?.getBoundingClientRect().height ?? 0;
  root.style.setProperty('--cl-topbar-h', `${Math.round(barHeight)}px`);
  // Where the document parks a section it has been asked to jump to is where "arrived"
  // has to be measured, or a section the browser has just landed counts as one pixel
  // short of itself. That offset is the page's scroll padding.
  arrivalLine = Number.parseFloat(getComputedStyle(root).scrollPaddingTop) || barHeight;
}

/**
 * The current exhibit is the last one whose top has passed under the sticky bar, not simply
 * one that happens to be on screen: two acts are on screen at every boundary, and picking
 * either of them by intersection alone makes the mark flicker between the pair. An act the
 * depth hides has no box, and its zero rect must not read as "arrived".
 */
function currentId(exhibits: readonly Exhibit[]): string {
  let current = exhibits[0]?.id ?? '';
  for (const { id } of exhibits) {
    const target = document.getElementById(id);
    if (!target || target.getClientRects().length === 0) continue;
    if (target.getBoundingClientRect().top - arrivalLine <= 1) current = id;
  }
  // The last section can be shorter than the space below it, and then its top never
  // reaches the line however far the reader scrolls: the document runs out first. A reader
  // at the foot of the page has arrived at the last exhibit by any honest reading.
  const root = document.documentElement;
  if (window.scrollY + window.innerHeight >= root.scrollHeight - 2) {
    return exhibits[exhibits.length - 1]?.id ?? current;
  }
  return current;
}

export function trackExhibitStrip(strip: HTMLElement): void {
  const exhibits: Exhibit[] = Array.from(
    strip.querySelectorAll<HTMLAnchorElement>('.exhibit-strip-item'),
    (link) => ({ id: link.hash.slice(1), link }),
  );
  if (exhibits.length === 0) return;

  const mark = (id: string): void => {
    for (const exhibit of exhibits) {
      if (exhibit.id === id) exhibit.link.setAttribute('aria-current', 'true');
      else exhibit.link.removeAttribute('aria-current');
    }
  };
  const setCurrent = (id: string): void => {
    mark(id);
    if (id === currentExhibitId) return;
    currentExhibitId = id;
    // The address bar is what "Copy link" hands out and what a reload restores, so it
    // follows the reader down the page. Only on a real change of exhibit: this runs on
    // every animation frame a scroll produces, and a `replaceState` per frame is throttled
    // by the browser rather than honoured. And only once the reader has scrolled — every
    // other way of arriving at a section writes its own anchor already.
    if (!hasScrolled) return;
    const url = new URL(window.location.href);
    if (url.hash === `#${id}`) return;
    url.hash = `#${id}`;
    window.history.replaceState(window.history.state, '', url);
  };
  const update = (): void => setCurrent(currentId(exhibits));

  // The cells are real anchors: the browser does the navigation and the history entry. A
  // plain press only marks its own cell at once; the scroll that follows confirms it. The
  // address is not written here, because that would make the navigation a no-op, and main.ts
  // would never hear the `hashchange` that opens the full lab for a hidden act.
  for (const { id, link } of exhibits) {
    link.addEventListener('click', (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      mark(id);
      currentExhibitId = id;
    });
  }
  publishHeight();
  window.addEventListener('resize', publishHeight);
  update();

  // The scroll is the signal, coalesced into one animation frame so a fast wheel costs one
  // recomputation per painted frame rather than one per event, and passive so it can never
  // delay the scroll it is watching.
  let frame = 0;
  window.addEventListener('scroll', () => {
    hasScrolled = true;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      update();
    });
  }, { passive: true });

  // The observer is a second trigger, for the times the document moves under a still
  // reader: a panel that finishes rendering changes which section is under the line
  // without any scroll event to say so. It watches the containers index.html ships, which
  // outlive every rebuild of what is inside them.
  const observer = new IntersectionObserver(update, {
    rootMargin: `-${Math.round(arrivalLine) + 8}px 0px -55% 0px`,
    threshold: 0,
  });
  for (const section of document.querySelectorAll('main > *')) observer.observe(section);

  // A change of depth shows or hides whole acts, which moves everything below them.
  onModeChange(update);
}
