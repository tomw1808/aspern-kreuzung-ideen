// Full-page pictures of the text sections at laptop and phone width.
//   npx tsx tools/pages.ts OUT_DIR "QUERY"
import { chromium } from "playwright";
const [out, query] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
for (const [name, width, height] of [["laptop", 1440, 900], ["phone", 390, 844]] as [string, number, number][]) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: width < 500 ? 2 : 1, hasTouch: width < 500, isMobile: width < 500 });
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && console.log(name, m.type(), m.text().slice(0, 400)));
  page.on("pageerror", (e) => console.log(name, "pageerror", e.message));
  await page.goto(`${process.env.GAME_URL ?? "http://localhost:5173/"}?${query}`);
  await page.waitForFunction(() => (window as any).__game?.firstFrame() > 0, undefined, { timeout: 60000 });
  await page.waitForFunction(() => !(window as any).__game.busy(), undefined, { timeout: 30000 });
  await page.screenshot({ path: `${out}/${name}-top.png` });
  console.log(name, await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth - innerWidth, height: document.documentElement.scrollHeight })));
  for (const id of ["zahlen", "daten", "ideen"]) {
    const el = page.locator(`#${id}`);
    await el.screenshot({ path: `${out}/${name}-${id}.png` });
  }
  await page.close();
}
await browser.close();
