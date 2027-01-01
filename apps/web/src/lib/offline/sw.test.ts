import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync("public/sw.js", "utf8");
const self = { addEventListener: () => {}, location: { origin: "https://app.test" } };
const codeUrls = new Function("self", `${source}; return codeUrls;`)(self) as (html: string) => string[];

describe("service worker codeUrls", () => {
  it("finds code inside route-group folders such as (app)", () => {
    const html = `<script src="/_next/static/chunks/app/(app)/attendance/page-1a.js" async></script>`;
    expect(codeUrls(html)).toEqual(["https://app.test/_next/static/chunks/app/(app)/attendance/page-1a.js"]);
  });

  it("finds tags and page-data entries once each", () => {
    const html = `<link href="/_next/static/css/a.css"/><script>["static/chunks/b.js","static/chunks/b.js"]</script>`;
    expect(codeUrls(html)).toEqual(["https://app.test/_next/static/css/a.css", "https://app.test/_next/static/chunks/b.js"]);
  });
});
