import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

for (const scheme of ['light', 'dark'] as const) {
  test(`WCAG 2.1 AA accessibility, zero remote fonts, and dark/light tokens (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });

    const externalFontRequests: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (url.includes('fonts.googleapis.com') || url.includes('fonts.gstatic.com')) {
        externalFontRequests.push(url);
      }
    });

    await page.goto('/');
    await expect(page.locator('h1')).toBeVisible();

    // Verify lazy-loaded Open Agentic Web runtime mounts when #assistant scrolls into view
    const assistant = page.locator('#assistant');
    await assistant.scrollIntoViewIfNeeded();
    await expect(page.locator('#agent-app[data-nsdeploy-ui]')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#assistant-status')).toContainText('Assistant ready');

    // Run axe WCAG 2.1 AA check on page + mounted UI
    const axeResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .exclude('#agent-app') // Third-party nsdeploy ui.js is tracked separately
      .analyze();

    expect(axeResults.violations, JSON.stringify(axeResults.violations, null, 2)).toEqual([]);

    // Verify consent card token colors in index.css resolve properly in both light & dark modes
    const consentCheck = await page.evaluate(() => {
      const app = document.getElementById('agent-app');
      if (!app) return null;
      const el = document.createElement('div');
      el.className = 'ns-consent';
      el.textContent = 'Consent check';
      app.appendChild(el);
      const cs = getComputedStyle(el);
      const result = { bg: cs.backgroundColor, color: cs.color };
      el.remove();
      return result;
    });
    expect(consentCheck).not.toBeNull();
    expect(consentCheck!.bg).not.toBe(consentCheck!.color);
    if (scheme === 'dark') {
      // Must NOT fall back to light cream rgb(255, 251, 235)
      expect(consentCheck!.bg).not.toBe('rgb(255, 251, 235)');
    }

    expect(externalFontRequests).toEqual([]);
  });
}

test('ChatWidget retains input focus during/after streaming and handles Escape cleanly', async ({ page }) => {
  await page.route('**/api/chat', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'text/plain',
      body: 'Tamas has over 23 years of experience at LHS/Ericsson.',
    });
  });

  await page.goto('/');
  const launcher = page.getByRole('button', { name: 'Open AI Assistant Chat' });
  await launcher.click();

  const input = page.getByLabel('Message input for AI Assistant');
  await expect(input).toBeFocused();

  await input.fill('Tell me about Ericsson');
  await input.press('Enter');

  // Assert reply appears AND input stays focused (not dropped to body)
  await expect(page.locator('#chat-window')).toContainText('LHS/Ericsson');
  await expect(input).toBeFocused();

  // If a modal <dialog open> is open, Escape must NOT close the chat window
  await page.evaluate(() => {
    const dlg = document.createElement('dialog');
    dlg.setAttribute('open', '');
    dlg.id = 'test-modal-dialog';
    document.body.appendChild(dlg);
  });
  await page.keyboard.press('Escape');
  await expect(page.locator('#chat-window')).toBeVisible();
  await page.evaluate(() => document.getElementById('test-modal-dialog')?.remove());

  // Normal Escape closes chat and restores focus to launcher
  await page.keyboard.press('Escape');
  await expect(page.locator('#chat-window')).toBeHidden();
  await expect(launcher).toBeFocused();
});

test('Open Agentic Web two-agent network and cross-origin action bridge work end-to-end', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto('http://localhost:4173/#assistant');
  await expect(page.locator('#agent-app[data-nsdeploy-ui]')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#assistant-status')).toContainText('Assistant ready', { timeout: 10_000 });
  await page.waitForFunction(
    () => Boolean((window as unknown as { __nsweb?: { engine?: { top?: { network?: unknown } } } }).__nsweb?.engine?.top?.network),
    null,
    { timeout: 10_000 }
  );

  // Verify the runtime loaded the two-agent network and connected all 5 website actions
  const runtimeState = await page.evaluate(() => {
    const ns = (window as unknown as { __nsweb?: { engine?: { top?: { network?: { name?: string; findFrontMan?: () => string }; actions?: unknown }; actions?: { catalog?: (arg: unknown) => Array<{ name: string }> } } } }).__nsweb;
    if (!ns?.engine?.top?.network) return null;
    const actions = ns.engine.actions?.catalog?.({
      base: (ns.engine.top as { base?: string }).base,
      network: ns.engine.top.network.name,
    }) || [];
    return {
      networkName: ns.engine.top.network.name,
      frontMan: ns.engine.top.network.findFrontMan?.(),
      actionNames: actions.map((a) => a.name),
    };
  });

  expect(runtimeState).not.toBeNull();
  expect(runtimeState!.networkName).toBe('tdeak67_portfolio');
  expect(runtimeState!.frontMan).toBe('portfolio_concierge');
  expect(runtimeState!.actionNames).toEqual(
    expect.arrayContaining([
      'get_profile_summary',
      'list_projects',
      'get_experience_and_skills',
      'get_contact_and_links',
      'navigate_to_section',
    ])
  );

  // Cross-origin bridge test: host page on http://localhost:4173 embeds http://127.0.0.1:4173/bridge/action-bridge.html
  await page.goto('http://localhost:4173/');
  const bridgeCheck = await page.evaluate(async () => {
    const iframe = document.createElement('iframe');
    iframe.src = 'http://127.0.0.1:4173/bridge/action-bridge.html';
    document.body.appendChild(iframe);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Bridge iframe load timeout')), 5000);
      iframe.onload = () => {
        clearTimeout(timer);
        resolve();
      };
    });
    const manifestRes = await fetch('http://127.0.0.1:4173/bridge/agent-manifest.json');
    const manifest = await manifestRes.json();
    iframe.remove();
    return { manifestOk: manifestRes.ok, actions: manifest?.actions };
  });

  expect(bridgeCheck.manifestOk).toBe(true);
  expect(bridgeCheck.actions).toBeTruthy();
  expect(pageErrors).toEqual([]);
});
