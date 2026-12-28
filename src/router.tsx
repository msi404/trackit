import {
  createRootRoute,
  createRoute,
  createRouter,
  createHashHistory,
  lazyRouteComponent,
} from "@tanstack/react-router";
import { Workspace } from "@/features/dashboard/Workspace";

const RelatedList = lazyRouteComponent(
  () => import("@/features/dashboard/RelatedList"),
);
const root = createRootRoute({ component: Workspace });
const routeTree = root.addChildren([
  createRoute({
    getParentRoute: () => root,
    path: "/",
    component: lazyRouteComponent(
      () => import("@/features/dashboard/Overview"),
    ),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/insights",
    component: lazyRouteComponent(
      () => import("@/features/dashboard/SprintInsights"),
    ),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/tree",
    validateSearch: (search): { ticket?: string } =>
      typeof search.ticket === "string" ? { ticket: search.ticket } : {},
    component: lazyRouteComponent(
      () => import("@/features/dashboard/tree/TicketTree"),
    ),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/pending",
    component: RelatedList,
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/linked",
    component: RelatedList,
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/kpi",
    component: lazyRouteComponent(
      () => import("@/features/dashboard/kpi/KpiCenter"),
    ),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/about",
    component: lazyRouteComponent(() => import("@/features/about/About")),
  }),
]);

export const makeRouter = (history = createHashHistory()) =>
  createRouter({ routeTree, history });
declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof makeRouter>;
  }
}
