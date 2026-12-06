import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

for (const scheme of ['light', 'dark'] as const) {
  test(`WCAG 2.1 AA across main page, chat conversation, BYOK settings, and legal pages (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error' || msg.type() === 'warning') {
        consoleErrors.push(`${msg.type()}: ${msg.text()}`);
      }
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const externalFontRequests: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (url.includes('fonts.googleapis.com') || url.includes('fonts.gstatic.com')) {
        externalFontRequests.push(url);
      }
    });

    await page.route('**/api/chat', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/x-ndjson',
        body: `${JSON.stringify({ t: 'Tamas has over 23 years at LHS/Ericsson.' })}\n`,
      });
    });

    await page.goto('/');
    await expect(page.locator('h1')).toBeVisible();
    await expect(page.locator('#assistant')).toHaveCount(0);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);

    // 1. Main page axe check
    const pageAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(pageAxe.violations, JSON.stringify(pageAxe.violations, null, 2)).toEqual([]);

    // 2. Chat conversation view axe check (after sending & receiving a reply)
    await page.getByRole('button', { name: 'Open AI Assistant Chat' }).click();
    const input = page.getByLabel('Message input for AI Assistant');
    await input.fill('Tell me about Ericsson');
    await input.press('Enter');
    await expect(page.locator('#chat-window')).toContainText('LHS/Ericsson');

    const chatAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(chatAxe.violations, JSON.stringify(chatAxe.violations, null, 2)).toEqual([]);

    // 3. BYOK Settings panel axe check
    await page.getByRole('button', { name: 'Open BYOK Settings' }).click();
    await expect(page.getByLabel('Enable Bring Your Own Key (BYOK)')).toBeVisible();

    const popupAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(popupAxe.violations, JSON.stringify(popupAxe.violations, null, 2)).toEqual([]);

    // 4. Legal pages axe check
    for (const legalPath of ['/impressum.html', '/datenschutz.html']) {
      await page.goto(legalPath);
      const legalAxe = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(legalAxe.violations, `${legalPath}: ${JSON.stringify(legalAxe.violations, null, 2)}`).toEqual([]);
    }

    expect(externalFontRequests).toEqual([]);
  });
}

test('ChatWidget retains input focus, handles Escape cleanly, and does not persist 502 errors', async ({ page }) => {
  let failNext = true;
  await page.route('**/api/chat', async (route) => {
    if (failNext) {
      failNext = false;
      await route.fulfill({
        status: 502,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'AI service returned an error' }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/x-ndjson',
      body: `${JSON.stringify({ t: 'Tamas has over 23 years of experience at LHS/Ericsson.' })}\n`,
    });
  });

  await page.goto('/');
  const launcher = page.getByRole('button', { name: 'Open AI Assistant Chat' });
  await launcher.click();

  const input = page.getByLabel('Message input for AI Assistant');
  await expect(input).toBeFocused();

  // First turn returns HTTP 502: error shown to user, but NOT saved to localStorage conversation history
  await input.fill('First failing question');
  await input.press('Enter');
  await expect(page.locator('#chat-window')).toContainText('AI service returned an error');
  await expect(input).toBeFocused();

  const storedAfterError = await page.evaluate(() => localStorage.getItem('tdeak_chat_recent_context'));
  expect(storedAfterError).toBeNull();

  // Second turn succeeds and IS stored
  await input.fill('Tell me about Ericsson');
  await input.press('Enter');
  await expect(page.locator('#chat-window')).toContainText('LHS/Ericsson');
  await expect(input).toBeFocused();

  const storedAfterSuccess = await page.evaluate(() => localStorage.getItem('tdeak_chat_recent_context'));
  expect(storedAfterSuccess).toContain('LHS/Ericsson');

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

test('ChatWidget BYOK validates key, delegates across two agents, isolates key, and keeps window clean', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  const authHeadersSeen: Array<{ url: string; auth: string }> = [];
  page.on('request', (req) => {
    const auth = req.headers()['authorization'];
    if (auth) {
      authHeadersSeen.push({ url: req.url(), auth });
    }
  });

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

  // Exercise full two-agent delegation:
  // Step 1: portfolio_concierge calls evidence_specialist
  // Step 2: evidence_specialist calls website_list_projects
  // Step 3: evidence_specialist summarizes grounded projects back to portfolio_concierge
  // Step 4: portfolio_concierge delivers final grounded reply to visitor
  let completionStep = 0;
  let capturedToolContent = '';
  await page.route('https://api.otari.ai/api/v1/chat/completions', async (route) => {
    completionStep++;
    const payload = route.request().postDataJSON() as { messages?: Array<{ role: string; content?: string }> };

    const makeToolSse = (id: string, name: string, args: string) =>
      [
        `data: ${JSON.stringify({
          id: `cmpl-${completionStep}`,
          model: 'gemini-3.8-flash',
          choices: [{
            index: 0,
            delta: {
              role: 'assistant',
              tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: args } }],
            },
            finish_reason: null,
          }],
        })}`,
        `data: ${JSON.stringify({
          id: `cmpl-${completionStep}`,
          model: 'gemini-3.8-flash',
          choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
        })}`,
        'data: [DONE]',
        '',
      ].join('\n\n');

    const makeTextSse = (content: string) =>
      [
        `data: ${JSON.stringify({
          id: `cmpl-${completionStep}`,
          model: 'gemini-3.8-flash',
          choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: null }],
        })}`,
        `data: ${JSON.stringify({
          id: `cmpl-${completionStep}`,
          model: 'gemini-3.8-flash',
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        })}`,
        'data: [DONE]',
        '',
      ].join('\n\n');

    if (completionStep === 1) {
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: makeToolSse(
          'call_spec_1',
          'evidence_specialist',
          JSON.stringify({ request: 'List Tamas projects matching audio' })
        ),
      });
      return;
    }

    if (completionStep === 2) {
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: makeToolSse(
          'call_proj_1',
          'website_list_projects',
          JSON.stringify({ query: 'decision' })
        ),
      });
      return;
    }

    if (completionStep === 3) {
      // Capture real projects.json data sent to evidence_specialist via website_list_projects
      const toolMsg = (payload.messages || []).find((m) => m.role === 'tool');
      capturedToolContent = toolMsg?.content ?? '';
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: makeTextSse('Grounded project: Song Analyser (Gemini Decision-1) at https://decision-audio.taskmind-ai.com.'),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: makeTextSse('Tamas built Song Analyser (Gemini Decision-1), live at https://decision-audio.taskmind-ai.com.'),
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
  await modelSelect.selectOption('gemini-3.8-flash');

  await page.getByRole('button', { name: 'Save & Return' }).click();
  await expect(page.locator('#chat-window')).toContainText('BYOK · gemini-3.8-flash');

  const input = page.getByLabel('Message input for AI Assistant');
  await input.fill('What decision audio project has Tamas built?');
  await input.press('Enter');

  await expect(page.locator('#chat-window')).toContainText('Song Analyser (Gemini Decision-1)');
  await expect(input).toBeFocused();
  expect(completionStep).toBe(4);
  expect(capturedToolContent).toContain('decision-model-audio');

  // Key isolation: Authorization header went ONLY to the selected BYOK router
  expect(authHeadersSeen.length).toBeGreaterThan(0);
  for (const item of authHeadersSeen) {
    expect(item.url.startsWith('https://api.otari.ai/')).toBe(true);
  }

  // No debug engine/key handle on window; read-only metadata only
  const globalsState = await page.evaluate(() => {
    const w = window as unknown as {
      __nsweb?: unknown;
      __tdeakAgentMeta?: { networkName?: string; frontMan?: string; actionNames?: string[] };
    };
    return {
      hasNsweb: w.__nsweb !== undefined,
      meta: w.__tdeakAgentMeta || null,
    };
  });

  expect(globalsState.hasNsweb).toBe(false);
  expect(globalsState.meta).not.toBeNull();
  expect(globalsState.meta!.networkName).toBe('tdeak67_portfolio');
  expect(globalsState.meta!.frontMan).toBe('portfolio_concierge');
  expect(globalsState.meta!.actionNames).toEqual(
    expect.arrayContaining([
      'get_profile_summary',
      'list_projects',
      'get_experience_and_skills',
      'get_contact_and_links',
      'navigate_to_section',
    ])
  );

  // Local bridge asset check (distinct origin)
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
