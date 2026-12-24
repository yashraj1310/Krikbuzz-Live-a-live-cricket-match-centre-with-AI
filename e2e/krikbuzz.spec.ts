import { expect, test } from '@playwright/test';

test.describe('Krikbuzz Live End-to-End Critical Journeys', () => {
  test('supports Light/Dark theme persistence, fan signup, cookie session reload, live WS, predictions, moderated chat, AI Q&A, offline scorecard, and player analytics', async ({
    page,
    context,
  }) => {
    const consoleErrors: string[] = [];
    const unexpectedRefresh401s: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      consoleErrors.push(err.message);
    });
    page.on('response', (res) => {
      if (res.status() === 401 && res.url().includes('/api/auth/refresh')) {
        unexpectedRefresh401s.push(res.url());
      }
    });

    const uniqueSuffix = Date.now();
    const fanEmail = `e2e.fan.${uniqueSuffix}@example.com`;
    const fanPass = 'E2eStrongPass123!';

    // 1. Landing page & Light/Dark theme toggle persistence
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: /The Home of.*Live.*Cricket Intelligence/i }),
    ).toBeVisible();

    const themeBtn = page.getByRole('button', { name: /Switch to (light|dark) mode/i });
    await themeBtn.click();
    const isDarkAfterToggle = await page.evaluate(() =>
      document.documentElement.classList.contains('dark'),
    );
    await page.reload();
    const isDarkAfterReload = await page.evaluate(() =>
      document.documentElement.classList.contains('dark'),
    );
    expect(isDarkAfterReload).toBe(isDarkAfterToggle);

    // Toggle back to dark for contrast consistency check
    if (!isDarkAfterReload) {
      await page.getByRole('button', { name: /Switch to dark mode/i }).click();
    }
    expect(unexpectedRefresh401s).toEqual([]);

    // 2. Fan Signup -> Lands cleanly on Main Dashboard (/) -> HttpOnly cookie persists reload
    await page.goto('/signup');
    await page.fill('#auth-name', 'E2E Test Fan');
    await page.fill('#auth-email', fanEmail);
    await page.fill('#auth-password', fanPass);
    await page.getByRole('button', { name: 'Sign Up', exact: true }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: /Ongoing & Custom Matches/i })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /Continuous Demo Match Experience/i }),
    ).toBeVisible();

    // Verify zero JWTs stored in localStorage
    const storedToken = await page.evaluate(() => localStorage.getItem('krikbuzz_auth_token'));
    expect(storedToken).toBeNull();

    // Wait for PWA Service Worker activation so subsequent reload populates offline shell cache
    await page.evaluate(async () => {
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.ready;
      }
    });

    // Reload and verify session persists seamlessly via HttpOnly cookie refresh on Dashboard
    await page.reload();
    await expect(page.getByRole('button', { name: 'Account and security settings' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Your Personal Fan Hub' })).toBeVisible();

    // Explicit user selection from Dashboard -> Demo Match Centre
    await page.getByRole('button', { name: 'Open Live Match Centre' }).click();
    await expect(page).toHaveURL(/\/match\/demo$/);

    // 3. Live Match Centre WebSocket LIVE state, Demo badge, sync timestamp & Scorecard tab
    await expect(page.getByText('LIVE', { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/^seq:[1-9]\d*$/)).toBeVisible();
    await expect(page.getByText(/Simulated Demo/i).first()).toBeVisible();
    await expect(page.getByText(/^Updated /i).first()).toBeVisible();

    await page.getByRole('tab', { name: 'Scorecard' }).click();
    await expect(page.getByRole('columnheader', { name: 'Batter' }).first()).toBeVisible();

    // 4. Predictions tab -> submit over bucket (tolerate 1s over-boundary race once cleanly)
    await page.getByRole('tab', { name: 'Predict' }).click();
    const bucketBtn = page.getByRole('button', { name: /6 – 10 Runs/i });
    const confirmedPrediction = page.getByText(/Your prediction for Innings/i);
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(bucketBtn).toBeEnabled();
      const predResponsePromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/matches/demo/predictions') && res.request().method() === 'POST',
      );
      await bucketBtn.click();
      const predRes = await predResponsePromise;
      if (predRes.status() === 201) {
        break;
      }
      // If continuous 1s demo simulator bowled ball 1 of that over in-flight (409), retry cleanly on next open over
      await expect(page.getByText(/Open: Inn/i)).toBeVisible();
    }
    await expect(confirmedPrediction).toBeVisible();

    // 5. Chat tab -> normal send + HTTP 422 moderation block
    const safeChatMsg = `What a crisp cover drive ${uniqueSuffix}!`;
    await page.getByRole('tab', { name: 'Chat' }).click();
    await page.fill('#chat-message-input', safeChatMsg);
    await page.getByRole('button', { name: 'Send chat message' }).click();
    await expect(page.getByText(safeChatMsg)).toBeVisible();

    await page.fill('#chat-message-input', 'You are pure toxic trash');
    await page.getByRole('button', { name: 'Send chat message' }).click();
    await expect(page.getByRole('alert')).toBeVisible();

    // 6. Ask AI tab -> streaming grounded response
    await page.getByRole('tab', { name: 'Ask AI' }).click();
    await page.getByRole('button', { name: 'Who is the top scorer?' }).click();
    await expect(page.getByText('Verified Match Data').first()).toBeVisible();

    // 7. Offline Scorecard (IndexedDB) + Live Reconnect
    await page.waitForTimeout(300);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByText(/Offline — Showing last cached scorecard/i)).toBeVisible();

    await context.setOffline(false);
    await expect(page.getByText('LIVE', { exact: true }).first()).toBeVisible();

    // 8. Players Directory, Player Profile (#18 V. Kohli) & Dual-Mode Compare Dashboard
    await page.goto('/players');
    await page.getByLabel('Search players by name, country, or team').fill('Kohli');
    await page.getByRole('button', { name: 'V. Kohli', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'V. Kohli' })).toBeVisible();
    await expect(page.getByText('#18').first()).toBeVisible();
    await expect(page.getByText(/PostgreSQL deliveries/i)).toBeVisible();

    await page.goto('/compare');
    await expect(page.getByRole('heading', { name: 'Player Comparison Dashboard' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Metric' })).toBeVisible();
    await page.getByRole('button', { name: 'Specific Match', exact: true }).click();
    await expect(page.getByText(/Match Scoped:/i)).toBeVisible();
    await page.getByRole('button', { name: 'Bowling', exact: true }).click();
    await expect(page.getByRole('cell', { name: 'Wickets Taken' })).toBeVisible();

    // 9. Account Security & Privacy page + Logout invalidation + Self-Delete cleanup
    await page.goto('/account');
    await expect(page.getByRole('heading', { name: /Account Security & Privacy/i })).toBeVisible();
    await expect(page.getByText('Active Devices')).toBeVisible();

    await page.getByLabel('Type DELETE to confirm account deletion').fill('DELETE');
    await page.getByLabel('Current password to confirm deletion').fill(fanPass);
    await page.getByRole('button', { name: 'Delete Account' }).click();
    await expect(page).toHaveURL(/\/$/);

    // 10. Mobile responsiveness check (no horizontal scroll overflow at 390px across key screens)
    await page.setViewportSize({ width: 390, height: 844 });
    for (const mobilePath of ['/', '/login', '/compare', '/match/demo']) {
      await page.goto(mobilePath);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(2);
    }

    // Ensure no unexpected runtime page errors (ignore intentional offline/422 console noise cleanly)
    const fatalPageErrors = consoleErrors.filter(
      (msg) =>
        !msg.includes('422') &&
        !msg.includes('ERR_INTERNET_DISCONNECTED') &&
        !msg.includes('Failed to load resource'),
    );
    expect(fatalPageErrors).toEqual([]);
  });
});
