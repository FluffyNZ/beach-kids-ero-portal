// Retired in p213 (child profile overhaul). Nothing imports this file.
//
// The child profile no longer carries its own copies of family-wide tools:
//   * invoices: a child's Fees tab lists that child's line on each invoice
//     and opens the invoice itself for any action (components/children/
//     profile/profile-cards.tsx, ChildInvoiceHistory);
//   * time away: one absence workflow with the fee decision and a preview
//     (components/children/profile/absence-drawer.tsx).
// The file is kept, empty, because files can't be removed from the project
// folder from here. It is safe to delete.
export {};
