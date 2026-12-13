const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright-core');
const fixture = require('./fixture.cjs');

async function walk(browser, width, height, theme) {
  const page = await browser.newPage({ viewport: { width, height }, colorScheme: theme, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  page.setDefaultTimeout(7500);
  await page.addInitScript(fixture);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'https://studio.test') return route.abort();
    return route.fulfill({ path: path.join(__dirname, '../../apps/desktop', url.pathname) });
  });
  await page.goto('https://studio.test/index.html');
  const find = selector => page.locator(selector);
  const button = name => page.getByRole('button', { name, exact: true });
  const tab = name => page.getByRole('tab', { name }).click();
  const escape = () => page.keyboard.press('Escape');
  const navigate = async id => {
    await find('[data-page="' + id + '"]').click();
    await find('#' + id).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, id);
  };

  await navigate('settings');
  await button(theme === 'dark' ? 'Dark' : 'Light').click();
  await find('#local-refresh-minutes').fill('12');
  await button('Save').click();
  await page.getByText('Local check interval saved.').waitFor();
  await navigate('repositories');
  await button('Select projects').click();
  assert.ok(await find('#pull').isDisabled());
  await page.getByText('Select all shown').click();
  await find('#pull').click();
  assert.equal(await find('.targets').innerText(), '/Users/Alex/Work/studio/web');
  await escape();
  await button('Done').click();
  await tab('GitHub');
  await page.getByLabel('Find a GitHub repository').fill('docs');
  await tab('GitLab');
  await button('Clone gitlab/docs').click();
  assert.match(await find('.path-preview').innerText(), /Work\/gitlab\/docs/);
  await escape();
  await tab('GitHub');
  assert.equal(await page.getByLabel('Find a GitHub repository').inputValue(), 'docs');
  await navigate('updates');
  await button('View project · studio/web').click();
  assert.equal(await find('#search').inputValue(), '/Users/Alex/Work/studio/web');

  await navigate('tools');
  await button('Manage Git versions').waitFor();
  await navigate('apps');
  const actions = button('More actions for VS Code');
  await actions.focus();
  for (const key of ['Enter', 'End', 'Enter']) await page.keyboard.press(key);
  await button('Cancel').waitFor();
  await page.waitForFunction(() => document.activeElement?.textContent === 'Cancel');
  await escape();
  await page.waitForFunction(() => document.activeElement?.ariaLabel === 'More actions for VS Code');
  await button('Manage VS Code versions').click();
  await button('Show available versions').click();
  await page.getByRole('option', { name: '1.104.3' }).click();
  assert.equal(await find('#version-confirm').innerText(), 'Downgrade');
  await button('Close').click();

  await navigate('node');
  await button('Install Node.js 24.11.1').click();
  await button('Use Node.js 24.11.1 by default').click();
  await button('Remove Node.js 24.11.1').waitFor();
  assert.ok(await button('Remove Node.js 24.11.1').isDisabled());
  await navigate('shell');
  await tab('File preview');
  await find('#shell-plugins').fill('git docker');
  await tab('Plugins');
  assert.ok(await find('[data-plugin=git]').isDisabled());
  await tab('File preview');
  assert.equal(await find('#shell-plugins').inputValue(), 'git docker');
  await button('Apply to preview').click();
  await tab('Plugins');
  await find('#plugin-search').fill('docker');
  assert.ok(await find('[data-plugin=docker]').isChecked());
  await tab('History');
  await find('.shell-history-list button').first().click();
  await find('.shell-history-list textarea').first().waitFor();
  await find('[aria-label^="Restore configuration"]').click();
  await page.getByText(/discard your unsaved edits/).waitFor();
  await button('Restore configuration').click();
  await page.getByText(/Configuration restored/).waitFor();

  await navigate('knowledge');
  await button('Scan project').click();
  await button('Analyze project…').click();
  assert.ok(await button('Send to Codex').isDisabled());
  await button('Choose source files · 1 of 2').click();
  await button('Clear selection').click();
  assert.ok(await button('Update preview').isDisabled());
  await button('Reset selection').click();
  await page.getByRole('button', { name: /Copy to chat/ }).click();
  await find('#k-reply').fill('unfinished reply');
  await escape();
  await button('Keep editing').click();
  assert.equal(await find('#k-reply').inputValue(), 'unfinished reply');
  await escape();
  await button('Discard reply').click();
  await find('#knowledge-review').waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
  console.log('Passed all eight views at', width, height, theme);
  await page.close();
}

(async () => {
  const executablePath = process.env.CHROMIUM_PATH;
  const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' });
  try {
    await walk(browser, 1130, 760, 'light');
    await walk(browser, 750, 512, 'dark');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
