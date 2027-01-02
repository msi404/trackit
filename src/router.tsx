import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  redirect,
} from "@tanstack/react-router";
import { overviewSearch } from "@/features/dashboard/reports/menu";
import { Workspace } from "@/features/dashboard/Workspace";
import { type Reason, reason } from "@/types/workspace";

const root = createRootRoute({ component: Workspace });
const routeTree = root.addChildren([
  createRoute({
    getParentRoute: () => root,
    path: "/",
    validateSearch: overviewSearch,
    component: lazyRouteComponent(
      () => import("@/features/dashboard/Overview"),
    ),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/stories",
    component: lazyRouteComponent(
      () => import("@/features/dashboard/story/UserStories"),
    ),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/tickets",
    component: lazyRouteComponent(
      () => import("@/features/dashboard/Overview"),
      "TicketList",
    ),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/insights",
    beforeLoad: () => {
      throw redirect({
        to: "/",
        search: { report: "Sprint report" },
        replace: true,
      });
    },
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/worklog",
    component: lazyRouteComponent(
      () => import("@/features/dashboard/worklog/Worklog"),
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
    validateSearch: (search): { reason?: Reason } => {
      const parsed = reason.safeParse(search.reason);
      return parsed.success ? { reason: parsed.data } : {};
    },
    component: lazyRouteComponent(
      () => import("@/features/dashboard/PendingReview"),
    ),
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
