import { test as base, expect } from "@playwright/test";

export { expect };

// e2e/server.ts serves every response with the online version's Content-Security-Policy.
// A blocked request is logged to the console, so a test fails when the app breaks the policy.
const violation = /Content[- ]Security[- ]Policy|violates the following|Refused to/;

// Specs that fake /api/session send their other requests to the local e2e server, whose real
// workspace differs from the faked one. The header is dropped on the way to that server; it is
// registered first, so specs' own routes still see it.
const workspaceHeader = "x-studio-workspace";

export const test = base.extend({
  page: async ({ page, context }, use) => {
    await context.route("**/api/**", (route) => {
      const { [workspaceHeader]: _dropped, ...headers } = route.request().headers();
      return route.fallback({ headers });
    });
    const violations: string[] = [];
    // Runs in every frame, including the srcdoc preview. Violations inside a Web Worker are not
    // visible here; the tests' own assertions catch a worker that stops working.
    await page.addInitScript({
      content:
        "document.addEventListener('securitypolicyviolation', (event) => console.error('Content-Security-Policy violation: ' + event.violatedDirective + ' ' + event.blockedURI + ' ' + event.sourceFile + ':' + event.lineNumber));",
    });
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
