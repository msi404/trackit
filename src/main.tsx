import { setBooleanFeatureFlagResolver } from "@atlaskit/platform-feature-flags";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { makeRouter } from "./router";
import "./index.css";

// Use stable local defaults without an Atlassian experimentation client.
setBooleanFeatureFlagResolver(() => false);

const router = makeRouter();
const queryClient = new QueryClient();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
