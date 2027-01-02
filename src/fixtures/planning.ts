import type { Scope } from "@/types/workspace";

const active = [
  {
    key: "WEB-312",
    title: "Manage delivery addresses",
    status: "In development",
    description:
      "As a returning customer, I want to manage my saved delivery addresses so that I can check out without re-entering my details.",
    criteria: [
      "Customers can add an address with a street and city. Both fields are required.",
      "Customers can choose one saved address as the default. Choosing another removes the previous default.",
      "Removing an address requires confirmation. The current default cannot be removed.",
    ],
    existing: [{ key: "WEB-313", title: "Implement the address storage API" }],
  },
  {
    key: "WEB-239",
    title: "Add CSV export to reports",
    status: "In QA",
    description:
      "As an analyst, I want to download the filtered report as a CSV file.",
    criteria: [
      "Export includes only rows matching the current filters.",
      "Preserve the visible column names and order.",
      "Disable export when there are no matching rows.",
    ],
    existing: [
      { key: "WEB-274", title: "Build the CSV formatter" },
      { key: "WEB-275", title: "Add the download button to reports" },
    ],
  },
  {
    key: "WEB-306",
    title: "Filter orders by payment status",
    status: "To Do",
    description:
      "Customer support needs to find orders with an outstanding payment.",
    criteria: [
      "Allow filtering by paid, pending or refunded status.",
      "Clearing the filter restores all orders.",
    ],
    existing: [],
  },
  {
    key: "WEB-291",
    title: "Recover an interrupted checkout",
    status: "Ready for QA",
    description: "Preserve the cart during a temporary network interruption.",
    criteria: [
      "Keep cart items and quantities when the connection drops.",
      "Show a retry action when the connection returns.",
    ],
    existing: [{ key: "WEB-298", title: "Persist the cart between sessions" }],
  },
  {
    key: "WEB-284",
    title: "Show delivery estimates in the cart",
    status: "To Do",
    description: "Display delivery estimates before submitting an order.",
    criteria: ["Update the estimate when the selected address changes."],
    existing: [],
  },
];
const previous = [
  {
    key: "WEB-219",
    title: "View payment history",
    status: "Done",
    description: "Customers can check recent charges on their account.",
    criteria: [
      "Show the latest payments first.",
      "Display the transaction status and amount.",
    ],
    existing: [],
  },
];
export const stories = (scope: Scope) =>
  (scope.sprint?.name === "Sprint 23" ? previous : active).map((item) => ({
    ...item,
    partial: false,
  }));
