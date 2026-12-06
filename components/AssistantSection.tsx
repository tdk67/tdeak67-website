import React, { useEffect, useRef } from 'react';

const AssistantSection: React.FC = () => {
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let cancelled = false;
    let started = false;

    const loadRuntime = async () => {
      if (started || cancelled) return;
      started = true;
      try {
        const siteModuleUrl: string = '/site.js';
        const mod = (await import(/* @vite-ignore */ siteModuleUrl)) as {
          AssistantMount?: { start?: () => Promise<unknown> };
        };
        if (!cancelled && mod?.AssistantMount?.start) {
          await mod.AssistantMount.start();
        }
      } catch (err) {
        const statusEl = document.getElementById('assistant-status');
        if (statusEl) {
          statusEl.textContent =
            'The assistant could not load. You can still browse the portfolio directly.';
        }
        console.error('Failed to mount /site.js', err);
      }
    };

    if (window.location.hash === '#assistant') {
      void loadRuntime();
    }

    const onOpenEvent = () => {
      void loadRuntime();
    };
    window.addEventListener('tdeak:open-assistant', onOpenEvent);

    const node = sectionRef.current;
    let observer: IntersectionObserver | null = null;
    if (node && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            observer?.disconnect();
            void loadRuntime();
          }
        },
        { rootMargin: '250px' }
      );
      observer.observe(node);
    } else {
      void loadRuntime();
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
      window.removeEventListener('tdeak:open-assistant', onOpenEvent);
    };
  }, []);

  return (
    <section
      ref={sectionRef}
      id="assistant"
      className="py-20 sm:py-28 bg-paper border-t border-rule"
      aria-label="Open Agentic Web Assistant"
    >
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8 gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-md bg-accent-wash border border-accent/20 text-accent text-xs font-semibold mb-3">
              OPEN AGENT NETWORK
            </div>
            <h2 className="text-3xl sm:text-5xl font-display font-semibold text-ink tracking-tight">
              Bring Your Own AI Key
            </h2>
            <p className="text-sm sm:text-base text-ink-2 mt-3 max-w-2xl leading-relaxed">
              Bring your own AI key to run my open two-agent portfolio assistant directly in your
              browser (Otari, OpenRouter, Google AI Studio, OpenAI, Anthropic, or a custom HTTPS
              endpoint). Your key stays in your browser and is never sent to my server.
            </p>
          </div>

          <div className="flex flex-col items-start sm:items-end gap-1.5">
            <span className="text-[11px] font-medium text-muted">For AI agents &amp; developers</span>
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              <a
                href="/agent-manifest.json"
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg bg-paper-hi border border-rule hover:border-accent text-ink-2 hover:text-accent transition-colors"
              >
                Agent Manifest ↗
              </a>
              <a
                href="/tdeak67_portfolio.network.json"
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg bg-paper-hi border border-rule hover:border-accent text-ink-2 hover:text-accent transition-colors"
              >
                Agent Network ↗
              </a>
            </div>
          </div>
        </div>

        <p
          id="assistant-status"
          role="status"
          aria-live="polite"
          className="text-xs font-medium text-muted mb-4"
        >
          Scroll here to load the browser-native assistant…
        </p>

        <div
          id="agent-app"
          className="ns-composed-app bg-paper-hi border border-rule-2 rounded-3xl p-4 sm:p-6 shadow-sm"
        >
          <div data-ns-slot="header" />
          <div className="assistant-panels">
            <div data-ns-slot="chat" />
            <div className="space-y-4">
              <div data-ns-slot="agents" />
              <div data-ns-slot="activity" hidden />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default AssistantSection;
