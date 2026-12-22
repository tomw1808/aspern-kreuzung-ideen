// Pictures of the page from a headless browser. Needs a running server (npm run dev or npm run preview).
//   npx tsx tools/shot.ts OUT_DIR NAME "QUERY" [width] [height] [wait ms] [scale]
import { chromium } from "playwright";

const [out, name, query, w = "1440", h = "900", wait = "1500", scale = "1"] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: Number(scale) });
page.on("console", (m) => ["error", "warning"].includes(m.type()) && console.log(m.type(), m.text().slice(0, 600)));
page.on("pageerror", (e) => console.log("pageerror", e.message));
const looks = (process.env.LOOKS ?? "").split(";").filter(Boolean); // several cameras: "name=x,y,h,x,y,h;..." without the page's controls
const t = Date.now();
await page.goto(`${process.env.GAME_URL ?? "http://localhost:5173/"}?${query}`);
await page.waitForFunction(() => (window as any).__game?.firstFrame() > 0, undefined, { timeout: 60000 });
console.log("first view after", Date.now() - t, "ms");
await page.waitForTimeout(Number(wait));
console.log(await page.evaluate(() => JSON.stringify({ fps: (window as any).__game.fps(), info: (window as any).__game.info(), clock: (window as any).__game.clock() })));
if (!looks.length) await page.screenshot({ path: `${out}/${name}.png` });
else await page.addStyleTag({ content: "#title,#tools,#dock,#shade{display:none!important}" });
for (const l of looks) {
  const [n, v] = l.split("=");
  await page.evaluate((c) => (window as any).__game.look(...c), v.split(",").map(Number));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${name}-${n}.png` });
}
await browser.close();
