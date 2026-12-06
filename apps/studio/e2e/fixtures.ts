import { test as base, expect } from "@playwright/test";

export { expect };

// e2e/server.ts serves every response with the online version's Content-Security-Policy.
// A blocked request is logged to the console, so a test fails when the app breaks the policy.
const violation = /Content[- ]Security[- ]Policy|violates the following|Refused to/;

export const test = base.extend({
  page: async ({ page, context }, use) => {
    const violations: string[] = [];
    // The context also reports Web Workers, which the page's own events do not.
    context.on("console", (message) => {
      if (violation.test(message.text()))
        violations.push(message.text() + " (" + message.location().url + ")");
    });
    page.on("pageerror", (error) => {
      if (violation.test(error.message)) violations.push(error.message);
    });
    await use(page);
    expect(violations, "Content-Security-Policy violations").toEqual([]);
  },
});
