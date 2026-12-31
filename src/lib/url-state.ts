/** Keeps the address in step with what's on screen (filter, search, the family that's open) without asking the server for the page again. A link, Back or a refresh then lands on the same view. */
export function replaceUrl(url: string) {
  if (typeof window === "undefined") return;
  try {
    window.history.replaceState(window.history.state, "", url);
  } catch {
    // Some embedded views don't allow it: the view still works, it just isn't remembered.
  }
}
