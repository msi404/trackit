import { setBooleanFeatureFlagResolver } from "@atlaskit/platform-feature-flags";
import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach, vi } from "vitest";

setBooleanFeatureFlagResolver(() => false);
// Allow cold imports of the lazy-loaded views on a fresh install.
configure({ asyncUtilTimeout: 3000 });
vi.stubGlobal("scrollTo", vi.fn());
// Without ResizeObserver, Recharts uses its initial dimensions in jsdom.
afterEach(cleanup);
