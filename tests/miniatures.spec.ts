import { test, expect } from '@playwright/test';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { AddressInfo } from 'net';

// The Miniatures Cabinet page (miniatures/ on the website) and its banner on the home page.
// These run on the local copy of the website, served by a tiny web server here, because the page
// loads its squads from data/squads.json and browsers won't do that from a file:
//   npx playwright test miniatures --headed
const SITE = path.resolve(__dirname, '..', '..', '..', 'Azure', 'HarrierCarrierWebsite');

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

test.describe('Miniatures Cabinet (local copy)', () => {

  test('the home page has the Miniatures banner, it loads, and it opens the page', async ({ page }) => {
    await page.goto(base + '/');
    // The banner panel links to the page
    const link = page.locator('section[aria-label="The Miniatures Cabinet"] a.miniatures-panel');
    await link.scrollIntoViewIfNeeded();
    await expect(link).toHaveAttribute('href', 'miniatures/');
    // Its picture loaded
    const img = link.locator('img');
    await expect.poll(() => img.evaluate(e => (e as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    // Clicking it opens the cabinet
    await link.click();
    await expect(page).toHaveURL(/\/miniatures\/$/);
    await expect(page.locator('h1')).toHaveText('The Miniatures Cabinet');
  });

  test('every squad has a card in the carousel and a bar in the time row', async ({ page }) => {
    // How many squads the data has
    const data = JSON.parse(fs.readFileSync(path.join(SITE, 'miniatures', 'data', 'squads.json'), 'utf8'));
    const squads = data.squads || data;
    await page.goto(base + '/miniatures/');
    // One card and one time bar for each
    await expect(page.locator('#stage .card')).toHaveCount(squads.length);
    await expect(page.locator('#track .bar')).toHaveCount(squads.length);
  });

  test('every thumbnail and main picture named in the data is in the folders', async () => {
    // Each squad's thumb and photos must exist under miniatures/
    const data = JSON.parse(fs.readFileSync(path.join(SITE, 'miniatures', 'data', 'squads.json'), 'utf8'));
    const squads = data.squads || data;
    const missing: string[] = [];
    for (const s of squads) {
      // The thumbnail
      if (!fs.existsSync(path.join(SITE, 'miniatures', s.thumb))) missing.push(s.thumb);
      // The main pictures
      for (const img of s.images || []) {
        if (!fs.existsSync(path.join(SITE, 'miniatures', img))) missing.push(img);
      }
    }
    expect(missing).toEqual([]);
  });

  test('clicking the centre squad opens its details with its photos', async ({ page }) => {
    await page.goto(base + '/miniatures/');
    // The centre card's thumbnail loads
    const centre = page.locator('#stage .card.on');
    await expect(centre).toHaveCount(1);
    await expect.poll(() => centre.locator('img').evaluate(e => (e as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    // Click it: the details open under the time row with its name
    const name = await centre.locator('.plate b').textContent();
    await centre.click();
    await expect(page.locator('#info')).toBeVisible();
    await expect(page.locator('#iName')).toHaveText(name || '');
    // Its gallery photos load
    const photos = page.locator('#gal img');
    expect(await photos.count()).toBeGreaterThan(0);
    for (const img of await photos.all()) {
      await img.scrollIntoViewIfNeeded();
      await expect.poll(() => img.evaluate(e => (e as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    }
  });

  test('the home link goes back to the home page', async ({ page }) => {
    await page.goto(base + '/miniatures/');
    // The link in the header
    await page.locator('header a.home').click();
    await expect(page).toHaveURL(base + '/');
  });
});
