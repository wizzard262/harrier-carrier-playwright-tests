import { test, expect, Page } from '@playwright/test';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { AddressInfo } from 'net';

// The Miniatures Cabinet page (miniatures/, tabs History, Fantasy, Tanks, Planes), its home page banner,
// and the same carousel on the portfolio's cars page (otherprojects/cars.html).
// These run on the local copy of the website, served by a tiny web server here, because the pages
// load their data.json files and browsers won't do that from a file:
//   npx playwright test miniatures --headed
const SITE = path.resolve(__dirname, '..', '..', '..', 'Azure', 'HarrierCarrierWebsite');

// The tabs, and where each one's data file is
const TABS = ['history', 'fantasy', 'tanks', 'planes'];
const dataFile = (tab: string) => path.join(SITE, 'miniatures', tab, 'data.json');
const CARS_DATA = path.join(SITE, 'assets', 'cars', 'data.json');

// Read a data file's items
function readItems(file: string): any[] {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  return data.items || data.squads || data;
}

// What each file ending is served as
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
};

let server: http.Server;
let base = '';

test.beforeAll(async () => {
  // Serve the website folder; a folder address serves its index.html
  server = http.createServer((req, res) => {
    // The file asked for, kept inside the website folder
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    let file = path.join(SITE, urlPath);
    if (!file.startsWith(SITE)) { res.writeHead(403); res.end(); return; }
    // A folder: use its index.html
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    // Missing: 404
    if (!fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    // Found: send it with its type
    res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  // Any free port
  await new Promise<void>(done => server.listen(0, '127.0.0.1', () => done()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise(done => server.close(done));
});

// Wait until a picture has loaded
async function expectLoaded(page: Page, selector: string) {
  const img = page.locator(selector).first();
  await img.scrollIntoViewIfNeeded();
  await expect.poll(() => img.evaluate(e => (e as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
}

// The details panel shows the centre card's item, without clicking anything
async function expectCentreDetails(page: Page) {
  const centre = page.locator('.cabinet .card.on');
  await expect(centre).toHaveCount(1);
  const name = await centre.locator('.plate b').textContent();
  await expect(page.locator('.cabinet .info')).toBeVisible();
  await expect(page.locator('.cabinet .i-name')).toHaveText(name || '');
}

test.describe('Miniatures Cabinet (local copy)', () => {

  test('the home page has the Miniatures banner, it loads, and it opens the page', async ({ page }) => {
    await page.goto(base + '/');
    // The banner panel links to the page
    const link = page.locator('section[aria-label="The Miniatures Cabinet"] a.miniatures-panel');
    await link.scrollIntoViewIfNeeded();
    await expect(link).toHaveAttribute('href', 'miniatures/');
    // Its picture loaded
    await expectLoaded(page, 'a.miniatures-panel img');
    // Clicking it opens the cabinet on the History tab
    await link.click();
    await expect(page).toHaveURL(/\/miniatures\/\?tab=history$/);
    await expect(page.locator('h1')).toHaveText('The Miniatures Cabinet');
    await expect(page.locator('[role=tab][aria-selected=true]')).toHaveText('History');
  });

  for (const tab of TABS) {
    test(`${tab} tab: a card for every model, the row under it, and the first picture loads`, async ({ page }) => {
      const items = readItems(dataFile(tab));
      await page.goto(base + '/miniatures/');
      // Choose the tab: it lights up and goes in the address
      await page.locator(`[role=tab][data-tab="${tab}"]`).click();
      await expect(page.locator(`[role=tab][data-tab="${tab}"]`)).toHaveAttribute('aria-selected', 'true');
      await expect(page).toHaveURL(new RegExp(`\\?tab=${tab}$`));
      // One card per model
      await expect(page.locator('.cabinet .card')).toHaveCount(items.length);
      // The row: a bar per model for years; a band per group and army for fantasy
      if (tab === 'fantasy') {
        const groups = new Set(items.map(i => i.group)).size;
        const armies = new Set(items.filter(i => i.army).map(i => i.army)).size;
        await expect(page.locator('.cabinet .bar')).toHaveCount(groups + armies);
      } else {
        await expect(page.locator('.cabinet .bar')).toHaveCount(items.length);
      }
      // The centre card's picture loads
      await expectLoaded(page, '.cabinet .card.on img');
    });
  }

  test('every thumbnail and photo named in the data files is there', async () => {
    const missing: string[] = [];
    // Each tab, and the cars
    const files = TABS.map(dataFile).concat([CARS_DATA]);
    for (const file of files) {
      const folder = path.dirname(file);
      for (const item of readItems(file)) {
        // The thumbnail
        if (!fs.existsSync(path.join(folder, item.thumb))) missing.push(path.join(folder, item.thumb));
        // The photos
        for (const photo of item.images || []) {
          const src = typeof photo === 'string' ? photo : photo.src;
          if (!fs.existsSync(path.join(folder, src))) missing.push(path.join(folder, src));
        }
      }
    }
    expect(missing).toEqual([]);
  });

  test('History: the centre model shows its details, photos and map without a click', async ({ page }) => {
    await page.goto(base + '/miniatures/?tab=history');
    await expectCentreDetails(page);
    // Its photos load
    expect(await page.locator('.cabinet .strip img').count()).toBeGreaterThan(0);
    await expectLoaded(page, '.cabinet .strip img');
    // History models have countries, so the map shows
    await expect(page.locator('.cabinet .mapcol')).toBeVisible();
  });

  test('the details follow the carousel and the tabs, and clicking the centre model leaves them showing', async ({ page }) => {
    await page.goto(base + '/miniatures/?tab=history');
    await expectCentreDetails(page);
    // Move on one: the details change to the new centre model
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.cabinet .card.on')).toHaveAttribute('data-i', '1');
    await expectCentreDetails(page);
    // Clicking the centre model, or pressing Escape, doesn't hide them
    await page.locator('.cabinet .card.on').click();
    await page.keyboard.press('Escape');
    await expectCentreDetails(page);
    // Another tab: its own first model's details
    const tanks = readItems(dataFile('tanks'));
    await page.locator('[role=tab][data-tab="tanks"]').click();
    await expect(page.locator('.cabinet .card')).toHaveCount(tanks.length);
    await expectCentreDetails(page);
    const shownName = await page.locator('.cabinet .i-name').textContent();
    expect(tanks.map(i => i.name)).toContain(shownName);
  });

  test('History runs through both world wars and Chernobyl to the modern mercenaries', async ({ page }) => {
    const items = readItems(dataFile('history'));
    await page.goto(base + '/miniatures/?tab=history#mercenary-special-forces');
    // The mercenaries are the last card, and have no countries, so no map
    await expect(page.locator('.cabinet .card.on')).toHaveAttribute('data-i', String(items.length - 1));
    await expectCentreDetails(page);
    await expect(page.locator('.cabinet .mapcol')).toBeHidden();
    // Chernobyl is the one before
    const beforeLast = page.locator(`.cabinet .card[data-i="${items.length - 2}"] .plate b`);
    await expect(beforeLast).toHaveText('Chernobyl Liquidators');
    // So many squads share the war years that the bars must share lanes, or the details get pushed off screen
    const rowHeight = await page.locator('.cabinet .time').evaluate(e => e.clientHeight);
    expect(rowHeight).toBeLessThan(220);
  });

  test('Fantasy: no map, and the centre model lights up its game and army bands', async ({ page }) => {
    await page.goto(base + '/miniatures/?tab=fantasy');
    // The first model is Warhammer: its game band is lit
    await expect(page.locator('.cabinet .bar.on', { hasText: 'Warhammer' })).toHaveCount(1);
    // Its details have no map
    await expectCentreDetails(page);
    await expect(page.locator('.cabinet .mapcol')).toBeHidden();
    // Models with no army sit under General fantasy
    await expect(page.locator('.cabinet .bar', { hasText: 'General fantasy' })).toHaveCount(1);
  });

  test('an address with a tab and a model opens on that model', async ({ page }) => {
    const tiger = readItems(dataFile('tanks')).find(i => i.id === 'tiger-i');
    await page.goto(base + '/miniatures/?tab=tanks#tiger-i');
    await expect(page.locator('[role=tab][aria-selected=true]')).toHaveText('Tanks');
    await expect(page.locator('.cabinet .card.on .plate b')).toHaveText(tiger.name);
    // With its details showing
    await expectCentreDetails(page);
  });

  test('sound is on by default, starts at the first click, and turning it off is remembered', async ({ page }) => {
    // Keep hold of the page's audio, to see if it's running
    await page.addInitScript(() => {
      const RealAudio = window.AudioContext;
      window.AudioContext = class extends RealAudio {
        constructor() { super(); (window as any).testAudio = this; }
      };
    });
    await page.goto(base + '/miniatures/');
    // On without touching anything
    await expect(page.locator('#snd')).toHaveText('🔊 Sound on');
    await expect(page.locator('#snd')).toHaveAttribute('aria-pressed', 'true');
    // The first click on the page starts the audio
    await page.locator('h1').click();
    await expect.poll(() => page.evaluate(() => (window as any).testAudio?.state)).toBe('running');
    // Turned off, it stays off next visit
    await page.locator('#snd').click();
    await expect(page.locator('#snd')).toHaveText('🔇 Sound off');
    await page.reload();
    await expect(page.locator('#snd')).toHaveText('🔇 Sound off');
  });

  test('the home link goes back to the home page', async ({ page }) => {
    await page.goto(base + '/miniatures/');
    await page.locator('header a.home').click();
    await expect(page).toHaveURL(base + '/');
  });
});

test.describe('Cars carousel on the portfolio (local copy)', () => {

  test('the portfolio links to the cars page and the models page', async ({ page }) => {
    await page.goto(base + '/portfolio.html');
    await expect(page.locator('#other-projects a[href="otherprojects/cars.html"]')).toHaveCount(1);
    await expect(page.locator('#other-projects a[href="miniatures/"]')).toHaveCount(1);
    // The cars link opens the cars page
    await page.locator('#other-projects a[href="otherprojects/cars.html"]').click();
    await expect(page.locator('h1')).toHaveText('Classic, kit cars and other mechanicals');
  });

  test('a card for every car, a years bar each, and the centre car shows its details and photo', async ({ page }) => {
    const cars = readItems(CARS_DATA);
    await page.goto(base + '/otherprojects/cars.html');
    // One card and one bar per car
    await expect(page.locator('.cabinet .card')).toHaveCount(cars.length);
    await expect(page.locator('.cabinet .bar')).toHaveCount(cars.length);
    // The centre car's picture loads, and its details show with the photo
    await expectLoaded(page, '.cabinet .card.on img');
    await expectCentreDetails(page);
    await expectLoaded(page, '.cabinet .strip img');
    // Cars have no countries, so no map
    await expect(page.locator('.cabinet .mapcol')).toBeHidden();
  });
});
