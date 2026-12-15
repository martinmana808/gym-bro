import { describe, expect, it } from "vitest";
import { onToast, showToast, TOAST_MS } from "./toast";

describe("toast", () => {
  it("tells every listener the message, each time with a new id", () => {
    const got: { id: number; message: string }[] = [];
    const off = onToast((t) => got.push(t));
    showToast("Set updated");
    showToast("Set updated");
    off();
    showToast("not heard");
    expect(got.map((t) => t.message)).toEqual(["Set updated", "Set updated"]);
    // A second save restarts the toast rather than being swallowed by the first.
    expect(got[1].id).toBeGreaterThan(got[0].id);
  });

  it("stays up long enough to read, short enough not to linger", () => {
    expect(TOAST_MS).toBeGreaterThanOrEqual(1500);
    expect(TOAST_MS).toBeLessThanOrEqual(3000);
  });
});
