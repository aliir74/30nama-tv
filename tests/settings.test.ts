import { expect, it, vi } from "vitest";
import { settings } from "../src/lib/settings";

it("persists partial changes and stops notifying unsubscribed viewers", () => {
  const setItem = vi.fn();
  vi.stubGlobal("localStorage", { setItem });
  try {
    const notify = vi.fn();
    const unsubscribe = settings.subscribe(notify);
    settings.set({ quality: 720 });
    expect(notify).toHaveBeenCalledOnce();
    expect(setItem).toHaveBeenCalledWith("30nama.settings", JSON.stringify(settings.get()));
    unsubscribe();
    settings.set({ audio: "6" });
    expect(settings.get()).toMatchObject({ quality: 720, audio: "6" });
    expect(notify).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});
