import { expect, it } from "vitest";

// Check feature code only. Atlaskit and the chart library own the underlying DOM.
const features = import.meta.glob(
  ["../features/**/*.tsx", "!../features/**/*.test.tsx"],
  { query: "?raw", import: "default", eager: true },
);

it("uses Atlaskit for standard feature UI and allows the existing chart integration", () => {
  expect(Object.keys(features).length).toBeGreaterThan(0);
  for (const [file, source] of Object.entries(features)) {
    expect(source, file).not.toMatch(
      /<(?:button|input|textarea|select|option|label|fieldset|dialog|table|thead|tbody|tr|th|td)(?=[\s/>])/,
    );
    expect(source, file).not.toMatch(
      /from\s+["']@\/components\/ui\/(?!chart["'])/,
    );
    expect(source, file).not.toMatch(/from\s+["'](?:@radix-ui\/|radix-ui["'])/);
  }
});
