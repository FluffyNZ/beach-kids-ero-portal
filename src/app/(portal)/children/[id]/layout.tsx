import { DM_Sans } from "next/font/google";

// p213: the redesigned child profile (and the child's enrolment record
// beneath it) uses DM Sans. The font is scoped to these pages only: the rest
// of Earlydesk keeps its existing typeface.
const dmSans = DM_Sans({ subsets: ["latin"], display: "swap", variable: "--font-child-profile" });

export default function ChildProfileLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={dmSans.className} data-child-profile-font>
      {children}
    </div>
  );
}
