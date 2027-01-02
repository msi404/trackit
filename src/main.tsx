import { setBooleanFeatureFlagResolver } from "@atlaskit/platform-feature-flags";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { limitPreviewCache } from "./features/dashboard/previewCache";
import { makeRouter } from "./router";
import "./index.css";

// Use stable local defaults without an Atlassian experimentation client.
setBooleanFeatureFlagResolver(() => false);

const router = makeRouter();
const queryClient = new QueryClient();
limitPreviewCache(queryClient.getQueryCache());
const root = document.getElementById("root");
if (!root) throw new Error("Missing Trackit root element");
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
