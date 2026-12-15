/**
 * A brief line confirming that a save, update or delete happened ("Set
 * updated"), shown by the <Toaster> in the bottom chrome. It never moves the
 * page or takes him anywhere: he stays where he was, and the toast fades out
 * on its own.
 *
 * Any component can call showToast(); the Toaster listens. A plain
 * EventTarget, so it needs no provider and works in tests outside a browser.
 */

export const TOAST_MS = 2000;

export type Toast = { id: number; message: string };

const bus = new EventTarget();
let lastId = 0;

export function showToast(message: string) {
  bus.dispatchEvent(new CustomEvent<Toast>("toast", { detail: { id: ++lastId, message } }));
}

/** Calls `listener` for every toast; returns the function that stops it. */
export function onToast(listener: (t: Toast) => void): () => void {
  const handler = (e: Event) => listener((e as CustomEvent<Toast>).detail);
  bus.addEventListener("toast", handler);
  return () => bus.removeEventListener("toast", handler);
}
