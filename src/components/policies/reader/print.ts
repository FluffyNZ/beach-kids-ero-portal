// Printing the selected version: the original file itself is sent to the
// printer, so its page breaks, forms and labels are exactly the document's
// own, and none of Earlydesk's menus are printed.

export type PrintResult = "printing" | "opened" | "failed" | "expired";

function looksLikeFile(res: Response): boolean {
  const type = (res.headers.get("Content-Type") ?? "").toLowerCase();
  return res.ok && !type.startsWith("text/html");
}

export async function printPolicyFile(fileUrl: string, isPdf: boolean): Promise<PrintResult> {
  // Phones and tablets can't print a PDF held inside a page: the original is
  // opened instead, and the device's own Share / Print is used from there.
  const touchOnly = typeof window !== "undefined" && window.matchMedia?.("(hover: none) and (pointer: coarse)").matches;
  if (!isPdf || touchOnly) {
    window.open(fileUrl, "_blank", "noopener,noreferrer");
    return "opened";
  }
  let res: Response;
  try {
    res = await fetch(fileUrl, { credentials: "same-origin", cache: "no-store" });
  } catch {
    return "failed";
  }
  if (res.status === 401 || (res.ok && !looksLikeFile(res))) return "expired";
  if (!res.ok) return "failed";
  const blob = new Blob([await res.arrayBuffer()], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  const done = () => {
    // Left in place while the print window is open; tidied afterwards.
    setTimeout(() => {
      URL.revokeObjectURL(url);
      frame.remove();
    }, 60_000);
  };
  return await new Promise<PrintResult>((resolve) => {
    frame.onload = () => {
      try {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
        resolve("printing");
      } catch {
        window.open(fileUrl, "_blank", "noopener,noreferrer");
        resolve("opened");
      }
      done();
    };
    frame.onerror = () => {
      done();
      resolve("failed");
    };
    frame.src = url;
    document.body.appendChild(frame);
  });
}
