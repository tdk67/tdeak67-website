import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

for (const scheme of ['light', 'dark'] as const) {
  test(`WCAG 2.1 AA accessibility on page and BYOK settings popup, zero remote fonts (${scheme})`, async ({ page }) => {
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
    // Main page stays uncluttered: no #assistant section on main page
    await expect(page.locator('#assistant')).toHaveCount(0);

    // Run axe WCAG 2.1 AA check on main page
    const pageAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(pageAxe.violations, JSON.stringify(pageAxe.violations, null, 2)).toEqual([]);

    // Open ChatWidget + BYOK Settings panel and verify axe WCAG 2.1 AA inside popup
    await page.getByRole('button', { name: 'Open AI Assistant Chat' }).click();
    await page.getByRole('button', { name: 'Open BYOK Settings' }).click();
    await expect(page.getByLabel('Enable Bring Your Own Key (BYOK)')).toBeVisible();

    const popupAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(popupAxe.violations, JSON.stringify(popupAxe.violations, null, 2)).toEqual([]);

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

  await expect(page.locator('#chat-window')).toContainText('LHS/Ericsson');
  await expect(input).toBeFocused();

  // Escape must NOT close chat if a modal <dialog open> is present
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

test('ChatWidget BYOK validates key, populates model list, and runs headless Open Agentic Web network', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.route('https://api.otari.ai/api/v1/models', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: [
          { id: 'deepseek-v4-flash' },
          { id: 'gemini-3.8-flash' },
          { id: 'claude-haiku-4.5' },
        ],
      }),
    });
  });

  let completionTurn = 0;
  await page.route('https://api.otari.ai/api/v1/chat/completions', async (route) => {
    completionTurn++;
    if (completionTurn === 1) {
      // First step: front agent calls website_get_profile_summary
      const sseToolCall = [
        `data: ${JSON.stringify({
          id: 'cmpl-1',
          model: 'deepseek-v4-flash',
          choices: [{
            index: 0,
            delta: {
              role: 'assistant',
              tool_calls: [{
                index: 0,
                id: 'call_profile_1',
                type: 'function',
                function: { name: 'website_get_profile_summary', arguments: '{}' },
              }],
            },
            finish_reason: null,
          }],
        })}`,
        `data: ${JSON.stringify({
          id: 'cmpl-1',
          model: 'deepseek-v4-flash',
          choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
        })}`,
        'data: [DONE]',
        '',
      ].join('\n\n');
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: sseToolCall,
      });
      return;
    }

    // Second step: streamed grounded final reply
    const sseReply = [
      `data: ${JSON.stringify({
        id: 'cmpl-2',
        model: 'deepseek-v4-flash',
        choices: [{
          index: 0,
          delta: {
            role: 'assistant',
            content: 'Tamas Deak is a Senior Solution Consultant & Agentic AI Engineer in Dietzenbach.',
          },
          finish_reason: null,
        }],
      })}`,
      `data: ${JSON.stringify({
        id: 'cmpl-2',
        model: 'deepseek-v4-flash',
        choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      })}`,
      'data: [DONE]',
      '',
    ].join('\n\n');
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: sseReply,
    });
  });

  await page.goto('http://localhost:4173/');
  await page.getByRole('button', { name: 'Open AI Assistant Chat' }).click();
  await page.getByRole('button', { name: 'Open BYOK Settings' }).click();

  await page.getByLabel('Enable Bring Your Own Key (BYOK)').check();
  await page.getByLabel('API Key (saved in browser localStorage)').fill('otk_test_valid_key');
  await page.getByRole('button', { name: 'Validate' }).click();

  await expect(page.getByText(/Key valid · Loaded top 3 models/)).toBeVisible();
  const modelSelect = page.getByLabel(/Model/);
  await expect(modelSelect).toHaveValue('deepseek-v4-flash');
  await modelSelect.selectOption('gemini-3.8-flash');

  await page.getByRole('button', { name: 'Save & Return' }).click();
  await expect(page.locator('#chat-window')).toContainText('BYOK · gemini-3.8-flash');

  const input = page.getByLabel('Message input for AI Assistant');
  await input.fill('Who is Tamas?');
  await input.press('Enter');

  await expect(page.locator('#chat-window')).toContainText('Senior Solution Consultant & Agentic AI Engineer in Dietzenbach');
  await expect(input).toBeFocused();

  // Verify the headless Open Agentic Web two-agent Engine ran and connected all 5 actions
  const runtimeState = await page.evaluate(() => {
    const ns = (window as unknown as {
      __nsweb?: {
        engine?: {
          top?: { network?: { name?: string; findFrontMan?: () => string }; base?: string };
          actions?: { catalog?: (arg: unknown) => Array<{ name: string }> };
        };
      };
    }).__nsweb;
    if (!ns?.engine?.top?.network) return null;
    const actions =
      ns.engine.actions?.catalog?.({
        base: ns.engine.top.base,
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

  // Cross-origin bridge check: http://localhost:4173 embeds http://127.0.0.1:4173/bridge/action-bridge.html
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
