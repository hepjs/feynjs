// Optional acceptance suite. Run against the local docs server with Playwright
// installed separately. No browser runner is shipped in the library or site.
const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium, webkit } = require("playwright");
const { readFileSync, existsSync } = require("node:fs");
const url = new URL("/playground/", process.env.FEYNJS_TEST_URL || "http://127.0.0.1:8000").href;
const fixture = "i1 [e-] -- a -- i2 [e+]\na -- [photon] b\nf1 [mu-] -- b -- f2 [mu+]";
const cc03 = "examples/ee-ww-cc03/cc03.feyn";
const panels = existsSync(cc03) ? readFileSync(cc03, "utf8") : "--- A\na -- b\n--- B\na -- b";
const shot = async (page, name) => {
  if (process.env.FEYNJS_SCREENSHOTS)
    await page.screenshot({ path: process.env.FEYNJS_SCREENSHOTS + "/" + name + ".png" });
};

for (const engine of [chromium, webkit]) {
  test(engine.name() + " · Design Mode", async t => {
    const browser = await engine.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 1350, height: 880 }, deviceScaleFactor: 1.5, hasTouch: true });
    const errors = [], requests = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", req => requests.push(new URL(req.url()).pathname));
    page.setDefaultTimeout(5000);
    const el = s => page.locator(s);
    const click = s => el(s).click();
    const action = name => click(`[data-do="${name}"]`);
    const source = () => el(".pg-source").inputValue();
    const model = async () => JSON.parse(await el(".pg-drawing metadata.feynjs-model").first().textContent());
    const edit = async src => {
      await el(".pg-source").fill(src);
      await el(".pg-source").blur();
    };
    const open = async () => {
      await action("design");
      await el(".dm-panel").waitFor();
      await page.waitForFunction(() => getComputedStyle(document.querySelector(".dm-scroll")).overflow === "auto");
    };
    const point = id => el(`[data-point="${id}"] .dm-hit`);
    const position = async id => {
      const rect = await point(id).boundingBox();
      return [rect.x + rect.width/2, rect.y + rect.height/2];
    };
    const cancel = async () => {
      await click("[data-cancel]");
      assert.equal(await el(".dm-grid").count(), 0);
    };

    await t.test("load only on demand, retry, keep processes read-only", async () => {
      await page.goto(new URL("/about/", url).href);
      assert.ok(!requests.some(u => /playground|design-geometry/.test(u)));
      await page.getByRole("link", { name: "Playground", exact: true }).click();
      await el(".pg-source").waitFor();
      assert.ok(!requests.some(u => /playground-design|design-geometry/.test(u)));
      const original = await source();
      await page.route("**/playground-design.js", route => route.abort(), { times: 1 });
      await action("design");
      await el(".pg-status.pg-error").waitFor();
      await open();
      assert.match(await el(".dm-read").innerText(), /automatic point IDs/);
      assert.equal(await el(".dm-grid").count(), 1);
      assert.equal(await el(".dm-points").count(), 0);
      await cancel();
      assert.equal(await source(), original);
      await open();
      await click("[data-example]");
      assert.equal(await source(), fixture);
    });

    await t.test("hold and reflow, no export of drafts, one undo, reload", async () => {
      await edit(fixture);
      await open();
      const link = page.url();
      const bx=Number((await model()).vertices.find(v=>v.id==="b").at[0].toFixed(6));
      const frame = () => el(".pg-drawing svg").first().getAttribute("viewBox");
      const box = await frame();
      await el("[name=point]").selectOption("b");
      await el("[name=y]").fill("0.5");
      assert.match(await el(".dm-notice").innerText(), /6 new pins/);
      assert.equal(await source(), fixture);
      assert.equal(page.url(), link);
      assert.equal(await frame(), box);
      assert.match(await el(".dm-summary").innerText(), /6 new/);
      assert.ok((await el(".dm-lines").innerText()).includes(`b at (${bx}, 0.5)`));
      await shot(page, engine.name() + "-design");
      await action("design");
      assert.ok(await el(".dm-panel").isVisible());
      await action("share");
      assert.match(await el(".pg-status").innerText(), /Apply or cancel/);
      await click(".pg-export");
      await action("svg");
      assert.ok(await el(".dm-panel").isVisible());
      await el("[name=policy]").selectOption("free");
      assert.match(await el(".dm-summary").innerText(), /1 new/);
      await click("[data-revert]");
      assert.equal(await el("[name=policy]").inputValue(), "hold");
      await click("[data-apply]");
      const saved = await source();
      assert.equal(saved.match(/ at \(/g).length, 6);
      const after = await model();
      await action("undo");
      assert.equal(await source(), fixture);
      await action("redo");
      assert.equal(await source(), saved);
      await page.reload();
      assert.deepEqual(await model(), after);
      assert.equal(await source(), saved);
      await edit(fixture);
      await open();
      await el("[name=policy]").selectOption("free");
      await el("[name=point]").selectOption("b");
      await el("[name=y]").fill("0.5");
      await click("[data-apply]");
      assert.equal(await source(), fixture + `\nb at (${bx}, 0.5)`);
    });

    await t.test("Force uses Grid proposals and keeps the original layout switch", async () => {
      const src = "layout: default\n" + fixture;
      for (const kind of ["square", "iso", "grid"]) {
        await edit(src);
        await open();
        await click(`[data-arrange="${kind}"]`);
        const view = await model();
        if (kind === "grid") {
          await shot(page, engine.name() + "-engineering-grid");
          const step = view.unit.x / 10;
          for (const v of view.vertices) for (const n of [v.x, v.y])
            assert.ok(Math.abs(n / step - Math.round(n / step)) < 1e-4);
        }
        await click("[data-apply]");
        assert.ok((await source()).startsWith(src));
        assert.doesNotMatch(await source(), /layout: grid/);
        assert.deepEqual(await model(), view);
      }
    });

    await t.test("drag, Esc, snap, zoom, adjacent stops and free positioning", async () => {
      await edit(fixture);
      await open();
      const mouse = page.mouse;
      assert.equal(await el("[name=density]").inputValue(), "10");
      assert.equal(await el(".dm-grid rect, [name=columns], [name=divisions]").count(), 0);
      await page.waitForFunction(() => {
        const stroke = kind => parseFloat(getComputedStyle(document.querySelector(".dm-" + kind)).strokeWidth);
        return stroke("major") > stroke("minor");
      });
      await el("[name=density]").selectOption("20");
      const path = () => el(".dm-major").getAttribute("d");
      const major = await path();
      await action("plus");
      assert.equal(await path(), major);
      const [x, y] = await position("b");
      await mouse.move(x + 3, y);
      await mouse.down();
      await mouse.move(x + 46, y + 40, { steps: 4 });
      await page.keyboard.press("Escape");
      await mouse.up();
      assert.ok(await el("[data-apply]").isDisabled());
      await mouse.move(x, y);
      await mouse.down();
      await mouse.move(x + 30, y + 18, { steps: 4 });
      await mouse.up();
      const coord = async axis => Number(await el(`[name=${axis}]`).inputValue());
      const sx = await coord("x"), sy = await coord("y");
      assert.ok(sx > 2 && sy < 0);
      await page.keyboard.press("ArrowRight");
      assert.ok(Math.abs(await coord("x") - sx - 0.05) < 1e-6);
      assert.equal(await coord("y"), sy);
      await page.keyboard.press("ArrowLeft");
      assert.equal(await coord("x"), sx);
      const [u, v] = await position("b");
      await page.keyboard.down("Alt");
      await mouse.move(u, v);
      await mouse.down();
      await mouse.move(u + 5, v + 6);
      await mouse.up();
      await page.keyboard.up("Alt");
      const [ex, ey] = await position("b");
      assert.ok(Math.abs(ex-u-5)<1.5 && Math.abs(ey-v-6)<1.5);
      await action("fit");
      await cancel();
      assert.equal(await source(), fixture);
    });

    await t.test("typed decimals, interrupted drag, version guard and ordinary tools", async () => {
      await edit(fixture);
      await open();
      const y = el("[name=y]");
      await y.focus();
      await y.selectText();
      await y.pressSequentially("-0.375");
      assert.equal(await y.inputValue(), "-0.375");
      await y.press("Enter");
      await click("[data-revert]");
      assert.ok(await el("[data-apply]").isDisabled());
      const [a, b] = await position("a");
      await page.mouse.move(a, b);
      await page.mouse.down();
      await page.mouse.move(a + 25, b - 35, { steps: 4 });
      await el(".pg-stage").dispatchEvent("pointercancel");
      await page.mouse.up();
      assert.ok(await el("[data-apply]").isDisabled());
      await y.fill("0.25");
      // Simulate an independent source update during the draft.
      await el(".pg-source").evaluate(input => { input.value += "\n% newer"; });
      await click("[data-apply]");
      assert.match(await el(".pg-status").innerText(), /Source changed/);
      await cancel();
      assert.ok((await source()).endsWith("% newer"));
      await edit(fixture);
      await click('[data-tool="draw"]');
      await el(".pg-stage").click({ position: { x: 54, y: 55 } });
      assert.match(await source(), /v1 at/);
      await action("undo");
      await click('[data-tool="move"]');
      assert.equal(await source(), fixture);
      await click(".pg-controls .pg-menu > button");
      await el('[data-switch="layout"]').selectOption("grid");
      await click('[data-grid="iso"]');
      assert.match(await source(), /grid: iso/);
      await click(".pg-controls .pg-menu > button");
      await open();
      assert.ok(await el(".dm-read").isVisible());
      await cancel();
    });

    await t.test("manual precision, invalid inputs, multiple panels, unsupported syntax", async () => {
      const src = "layout: manual\na at (0, 0)\nb [dot] at (2.000, 0) % retain\na -- [photon] b";
      await edit(src);
      await open();
      await el("[name=point]").selectOption("b");
      await el("[name=y]").fill("");
      assert.ok(await el("[data-apply]").isDisabled());
      await el("[name=y]").fill("-0.125");
      await click("[data-apply]");
      assert.equal(await source(), src.replace("2.000, 0", "2.000, -0.125"));
      for (const text of ["", "a -- [", "layout: grid\na -- b", "a at (0, 1)\nb at (a)\na -- b", "a at (0,1)\na at (1,1)", panels]) {
        await edit(text);
        await open();
        assert.ok(await el(".dm-read").isVisible(), text.slice(0, 30));
        await cancel();
        assert.equal(await source(), text);
      }
      if (existsSync(cc03)) for (const panel of panels.split(/^---.*\n/m).slice(1)) {
        await edit(panel);
        await open();
        await el("[name=point]").selectOption("wp");
        await el("[name=y]").fill("1.17");
        await click("[data-apply]");
        assert.equal(await source(), panel.replace("wp at (2.55, 1.05)", "wp at (2.55, 1.17)"));
      }
    });

    await t.test("ordinary SVG and PNG decode, TikZ and Why retain the requested source", async () => {
      await edit("background: grid\n" + fixture);
      await open();
      await el("[name=y]").fill("-0.2");
      await click("[data-apply]");
      const saved = await source();
      await action("why");
      assert.match(await source(), /debug: on/);
      await action("undo");
      assert.equal(await source(), saved);
      for (const format of ["svg", "png"]) {
        await click(".pg-export");
        const [download] = await Promise.all([page.waitForEvent("download"), action(format)]);
        const bytes = readFileSync(await download.path());
        if (format === "svg") assert.doesNotMatch(bytes.toString(), /dm-grid|dm-points|pg-handle|dm-hit/);
        const image = "data:image/" + (format === "svg" ? "svg+xml" : "png") + ";base64," + bytes.toString("base64");
        assert.ok(await page.evaluate(async url => {
          const img = new Image();
          img.src = url;
          await img.decode();
          return img.naturalWidth > 0 && img.naturalHeight > 0;
        }, image));
      }
      await click(".pg-export");
      await action("tikz");
      assert.match(await el(".pg-output code").innerText(), /tikzpicture|feynmandiagram/);
      assert.doesNotMatch(await el(".pg-output code").innerText(), /dm-grid|dm-points/);
      await action("close");
    });

    await t.test("mobile and dark theme, touch selection, restore library and navigation", async () => {
      await edit(fixture);
      await el(".pg-search input").fill("gluon");
      await el('label[for="__palette_1"]').click();
      await page.setViewportSize({ width: 390, height: 844 });
      await open();
      await point("b").tap();
      assert.equal(await el("[name=point]").inputValue(), "b");
      await el("[name=snap]").uncheck();
      await el("[name=y]").fill("0.5");
      await shot(page, engine.name() + "-mobile");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await cancel();
      assert.equal(await el(".pg-search input").inputValue(), "gluon");
      await page.setViewportSize({ width: 1350, height: 880 });
      await open();
      await page.getByRole("link", { name: "About", exact: true }).click();
      await el(".dm-panel").waitFor({ state: "detached" });
      await page.getByRole("link", { name: "Playground", exact: true }).click();
      await open();
      assert.equal(await el(".dm-panel").count(), 1);
      await cancel();
      assert.deepEqual(errors, []);
    });
  });
}
