import { setBooleanFeatureFlagResolver } from "@atlaskit/platform-feature-flags";
import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach, vi } from "vitest";

setBooleanFeatureFlagResolver(() => false);
// The first route can take several seconds to import on Windows.
configure({ asyncUtilTimeout: 10_000 });
vi.stubGlobal("scrollTo", vi.fn());
// Without ResizeObserver, Recharts uses its initial dimensions in jsdom.
afterEach(cleanup);
