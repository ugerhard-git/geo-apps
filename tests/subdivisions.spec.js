// Subdivision clouds: the subdivisions can be a random handful or chosen by
// hand. Wikidata and CLDR are answered by the test, so it doesn't depend on
// either service. Run with the smoke tests (`npm run test:smoke`).

import { expect, test } from "@playwright/test";

const TERRITORIES = {
  main: {
    en: {
      localeDisplayNames: {
        territories: {
          AU: "Australia",
          US: "United States",
          FR: "France",
          NG: "Nigeria",
          IN: "India",
        },
      },
    },
  },
};

/** Six made-up regions, each with a population and an area in km². */
const REGIONS = ["Avalon", "Brightwater", "Coldharbour", "Dunmore", "Eastmarch", "Fairhaven"];
const SPARQL = {
  results: {
    bindings: REGIONS.map((name, i) => ({
      sub: { value: `http://www.wikidata.org/entity/Q${1000 + i}` },
      subLabel: { value: name },
      population: { value: String((i + 1) * 100_000) },
      area: { value: String((i + 1) * 1000) },
      areaUnit: { value: "http://www.wikidata.org/entity/Q712226" },
    })),
  },
};

/** @param {import("@playwright/test").Page} page */
async function open(page) {
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "127.0.0.1") return route.continue();
    if (url.hostname === "cdn.jsdelivr.net" && url.pathname.endsWith("/territories.json"))
      return route.fulfill({ json: TERRITORIES });
    if (url.hostname === "query.wikidata.org") return route.fulfill({ json: SPARQL });
    return route.abort();
  });
  await page.addInitScript(() => localStorage.setItem("geo-apps.welcome.subdivisions", "1"));
  await page.goto("/apps/subdivisions/");
  // The first example loads by itself.
  await expect(page.locator("#sheetWrap")).toBeVisible();
  return errors;
}

/** The names the Sources panel lists: one per subdivision on the sheet. */
const shown = (/** @type {import("@playwright/test").Page} */ page) =>
  page
    .locator("#sourceList dt")
    .evaluateAll((dts) =>
      dts.map((d) => d.textContent).filter((t) => t !== "Subdivisions" && t !== "Country names"),
    );

test("subdivisions can be chosen by hand, and the cloud shows just those", async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator("#chooser")).toBeHidden();
  const random = await shown(page);
  expect(random).toHaveLength(3); // half of six, by default

  // Switching keeps what was showing, ticked.
  await page.click("#pickHand");
  await expect(page.locator("#chooser")).toBeVisible();
  await expect(page.locator("#randomControls")).toBeHidden();
  await expect(page.locator("#chooseList label")).toHaveCount(6);
  await expect(page.locator("#chooseCount")).toHaveText("3 of 6 chosen");
  expect((await shown(page)).sort()).toEqual(random.slice().sort());

  // Tick exactly two.
  await page.click("#chooseNone");
  await expect(page.locator("#sheetWrap")).toBeHidden();
  await expect(page.locator("#chooseCount")).toContainText("None chosen yet");
  await page.getByLabel("Brightwater").check();
  await page.getByLabel("Eastmarch").check();
  await expect(page.locator("#chooseCount")).toHaveText("2 of 6 chosen");
  await expect(page.locator("#sheetWrap")).toBeVisible();
  expect((await shown(page)).sort()).toEqual(["Brightwater", "Eastmarch"]);

  // Sizing by area keeps the choice.
  await page.click("#byArea");
  expect((await shown(page)).sort()).toEqual(["Brightwater", "Eastmarch"]);

  await page.click("#chooseAll");
  await expect(page.locator("#chooseCount")).toHaveText("6 of 6 chosen");
  expect(await shown(page)).toHaveLength(6);

  // Back to random: the list goes, the slider returns.
  await page.click("#pickRandom");
  await expect(page.locator("#chooser")).toBeHidden();
  await expect(page.locator("#randomControls")).toBeVisible();
  expect(await shown(page)).toHaveLength(3);

  const [png] = await Promise.all([page.waitForEvent("download"), page.click("#dlPng")]);
  expect(png.suggestedFilename()).toMatch(/\.png$/);
  expect(errors).toEqual([]);
});

test("a new country starts from a random handful, ticked", async ({ page }) => {
  const errors = await open(page);
  await page.click("#pickHand");
  await page.click("#chooseAll");
  await page.click("#rndCountry");
  await expect(page.locator("#chooseCount")).toHaveText("3 of 6 chosen");
  expect(await shown(page)).toHaveLength(3);
  expect(errors).toEqual([]);
});

test("the subdivisions can be copied as plain text, those shown or all", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const errors = await open(page);
  await page.click("#pickHand");
  await page.click("#chooseNone");
  await page.getByLabel("Eastmarch").check();
  await page.getByLabel("Avalon").check();
  const area = page.locator("#plainList");
  await expect(area).toHaveValue("Avalon\nEastmarch");
  await page.click("#textAll");
  await expect(page.locator("#textAll")).toHaveText("All 6");
  await expect(area).toHaveValue(REGIONS.join("\n"));
  await page.click("#copyText");
  await expect(page.locator("#copyNote")).toHaveText("Copied.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(REGIONS.join("\n"));
  await page.click("#textShown");
  await expect(area).toHaveValue("Avalon\nEastmarch");
  expect(errors).toEqual([]);
});
