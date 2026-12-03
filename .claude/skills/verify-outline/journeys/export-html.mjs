// Download a document as HTML through "Document options" → Export → HTML,
// then open the downloaded file and screenshot it.
// Args: doc= (path such as /doc/<slug>, required), expect= (text in the file).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export default async ({ page, context, click, step, args, log }) => {
  if (!args.doc) {
    throw new Error("doc= is required");
  }
  await page.goto(args.doc);
  await page.waitForLoadState("networkidle");
  await click(page.getByRole("button", { name: "Document options" }));
  await click(page.getByRole("menuitem", { name: "Export" }));
  const htmlItem = page.getByRole("menu", { name: "Export" }).getByRole("menuitem", { name: /^HTML/ });
  await htmlItem.waitFor();
  await step("export-menu");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    // A pointer move to the submenu crosses "Copy" and closes it, so use the keyboard.
    htmlItem.focus().then(() => page.keyboard.press("Enter")),
  ]);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "outline-export-")), download.suggestedFilename());
  await download.saveAs(file);
  const html = fs.readFileSync(file, "utf8");
  const stylesheet = html.match(/https:\/\/cdn\.jsdelivr\.net\/npm\/katex@[^"]+/)?.[0];
  log("file:", file, "stylesheet:", stylesheet);
  if (args.expect && !html.includes(args.expect)) {
    throw new Error(`downloaded HTML does not include ${JSON.stringify(args.expect)}`);
  }

  const view = await context.newPage();
  await view.goto(`file://${file}`, { waitUntil: "networkidle" });
  await view.evaluate(() => document.fonts.ready);
  const errors = await view.locator(".katex-error").count();
  if (errors !== 0) {
    throw new Error(`${errors} KaTeX error nodes in export`);
  }
  await step("downloaded-html", view);
  return { file, stylesheet };
};
