// Mounts the Open Agentic Web browser runtime inside #agent-app.
// Loaded lazily via AssistantSection.tsx or <script type="module" src="/site.js"></script>.

export class AssistantMount {
  static started = false;

  static async start() {
    if (AssistantMount.started) return AssistantMount.engine || null;
    const status = document.querySelector("#assistant-status");
    const appEl = document.querySelector("#agent-app");
    if (!status || !appEl) return null;

    AssistantMount.started = true;
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      const needsKey =
        !booted.engine.mockLLM &&
        (!booted.engine.byokKey || booted.engine.byokKey === "demo");
      status.textContent = needsKey
        ? "Assistant ready (BYOK). Add your AI provider key in AI model settings below."
        : "Assistant connected to this page.";
      return booted.engine;
    } catch (error) {
      AssistantMount.started = false;
      status.textContent =
        "The assistant could not load. You can still browse the portfolio directly.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }
}

if (typeof document !== "undefined") {
  const bootWhenReady = () => {
    if (document.querySelector("#agent-app")) {
      AssistantMount.start();
    }
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootWhenReady, { once: true });
  } else {
    bootWhenReady();
  }
}
