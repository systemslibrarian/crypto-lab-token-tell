/**
 * The guard's focus rule, pinned on its own, because the place it went wrong is a race a
 * whole-page test only reproduces by holding WebCrypto open (e2e/claims.spec.ts does that
 * for Act IX). Here the race is staged directly: focus is on one control when a run starts
 * and on <body> when it ends, which is what a reader who presses the Demo / Full lab
 * switch and then follows a link leaves behind.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { runGuarded } from './busy.ts';

/** restoreFocus waits one turn of the event loop; wait two. */
const settle = (): Promise<void> => new Promise((done) => { window.setTimeout(done, 10); });

function control(label: string): HTMLButtonElement {
  const node = document.createElement('button');
  node.textContent = label;
  document.body.append(node);
  return node;
}

afterEach(() => {
  (document.activeElement as HTMLElement | null)?.blur?.();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('runGuarded focus', () => {
  it('a run no reader started never moves focus when it ends, whatever held focus as it began', async () => {
    const depthSwitch = control('Full lab');
    const runButton = control('Detect');
    const region = document.createElement('div');
    document.body.append(region);
    const focus = vi.spyOn(depthSwitch, 'focus');
    depthSwitch.focus();
    expect(document.activeElement).toBe(depthSwitch);
    focus.mockClear();

    await runGuarded(async () => {
      // A link followed mid-run leaves focus on <body>.
      depthSwitch.blur();
      await Promise.resolve();
    }, { controls: [runButton], region, startedBy: null });
    await settle();

    expect(focus).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
  });

  it('a nested run inside a render-time run leaves focus alone too', async () => {
    const depthSwitch = control('Full lab');
    const focus = vi.spyOn(depthSwitch, 'focus');
    await runGuarded(async () => {
      // The reader presses the switch after the outer run began and before the inner one.
      depthSwitch.focus();
      focus.mockClear();
      await runGuarded(async () => {
        depthSwitch.blur();
        await Promise.resolve();
      }, { startedBy: null });
    }, { startedBy: null });
    await settle();

    expect(focus).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
  });

  it('a pressed control gets focus back without scrolling the page', async () => {
    const pressed = control('Run');
    const focus = vi.spyOn(pressed, 'focus');
    pressed.focus();
    focus.mockClear();

    const other = control('Reset');
    await runGuarded(async () => {
      // In a browser, disabling the focused control drops the reader on <body>; the DOM
      // used here keeps focus on a disabled button, so the drop is staged directly.
      pressed.blur();
      await Promise.resolve();
    }, { controls: [other] });
    await settle();

    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(pressed);
    expect(other.disabled).toBe(false);
  });

  it('a reader who moved on keeps their place', async () => {
    const pressed = control('Run');
    const elsewhere = control('Elsewhere');
    const focus = vi.spyOn(pressed, 'focus');
    pressed.focus();
    focus.mockClear();

    await runGuarded(async () => {
      elsewhere.focus();
      await Promise.resolve();
    }, { controls: [pressed] });
    await settle();

    expect(focus).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(elsewhere);
  });
});
