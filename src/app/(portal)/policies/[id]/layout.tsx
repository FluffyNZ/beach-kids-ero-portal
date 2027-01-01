import { DM_Sans } from "next/font/google";

// p214: the policy reader uses DM Sans, like the child profile (p213). The
// font is scoped to a policy's own page: the register and the rest of
// Earlydesk keep their existing typeface.
const dmSans = DM_Sans({ subsets: ["latin", "latin-ext"], display: "swap", variable: "--font-policy-reader" });

export default function PolicyReaderLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={dmSans.className} data-policy-font>
      {children}
    </div>
  );
}
