import { test, expect, Page } from '@playwright/test';
import path from 'path';

// The home page's split panels: two games in one panel, cut down the middle by a comic-book zigzag.
// These run on the local copy of the website (so they work before it is pushed):
//   npx playwright test split-panels --headed
const HOME = 'file:///' + path.resolve(__dirname, '..', '..', '..', 'Azure', 'HarrierCarrierWebsite', 'index.html').replace(/\\/g, '/');

// Each split panel: what its section is called, and where its left and right halves go
const PANELS = [
  { label: 'Railhead', left: 'https://wizzard262.github.io/railhead/', right: 'https://wizzard262.github.io/beachhead-normandy/' },
  { label: 'Robot Boulder Tree', left: 'https://www.roblox.com/games/105871458207403/RobotBoulderTree', right: 'https://wizzard262.github.io/robot-boulder-tree/' },
];

// The link under a point of a panel: x and y are fractions of its width and height
async function linkAt(page: Page, label: string, x: number, y: number) {
  // Find the panel by the start of its label and bring it on screen
  const panel = page.locator(`section.split-panel[aria-label^="${label}"]`);
  await panel.scrollIntoViewIfNeeded();
  // Where that point is on the screen now
  const box = await panel.boundingBox();
  if (!box) throw new Error('panel not shown: ' + label);
  const screenX = box.x + box.width * x;
  const screenY = box.y + box.height * y;
  // The link at that point, if any
  return page.evaluate(([px, py]) => {
    const el = document.elementFromPoint(px, py);
    const link = el ? el.closest('a') : null;
    return link ? link.href : null;
  }, [screenX, screenY]);
}

test.describe('Home page split panels (local copy)', () => {

  for (const width of [1600, 390]) {
    test.describe(`${width}px wide`, () => {

      test.beforeEach(async ({ page }) => {
        // A wide screen (halves side by side) and a phone (halves stacked)
        await page.setViewportSize({ width, height: 900 });
        await page.goto(HOME);
      });

      for (const p of PANELS) {
        test(`${p.label}: each half goes to its own game, and both pictures load`, async ({ page }) => {
          // Side by side: the left and right quarters; stacked: the top and bottom quarters
          const wide = width >= 700;
          const first = wide ? await linkAt(page, p.label, 0.25, 0.5) : await linkAt(page, p.label, 0.5, 0.25);
          const second = wide ? await linkAt(page, p.label, 0.75, 0.5) : await linkAt(page, p.label, 0.5, 0.75);
          expect(first).toBe(p.left);
          expect(second).toBe(p.right);

          // Both halves' pictures are loaded
          const images = page.locator(`section.split-panel[aria-label^="${p.label}"] .split-half img`);
          await expect(images).toHaveCount(2);
          for (const img of await images.all()) {
            await img.scrollIntoViewIfNeeded();
            await expect.poll(() => img.evaluate(e => (e as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
          }
        });
      }

      test('the Now on Roblox badge sits on the Roblox half and goes to Roblox', async ({ page }) => {
        // The badge is shown and links to the Roblox game
        const badge = page.locator('section.robot-boulder-split a.roblox-badge');
        await badge.scrollIntoViewIfNeeded();
        await expect(badge).toBeVisible();
        await expect(badge).toHaveAttribute('href', PANELS[1].left);
        // It is inside the Roblox half: the left half when wide, the top half on a phone
        const panelBox = await page.locator('section.robot-boulder-split').boundingBox();
        const badgeBox = await badge.boundingBox();
        if (width >= 700) {
          expect(badgeBox!.x + badgeBox!.width).toBeLessThan(panelBox!.x + panelBox!.width * 0.46);
        } else {
          expect(badgeBox!.y + badgeBox!.height).toBeLessThan(panelBox!.y + panelBox!.height * 0.5);
        }
      });
    });
  }
});
