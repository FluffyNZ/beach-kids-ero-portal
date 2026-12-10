import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { DemoForm } from "./demo-form";
import { ProductPreview } from "./product-preview";
import { SiteHeader } from "./site-header";

// The public homepage at earlydesk.nz for signed-out visitors. Static: it
// reads no cookies and fetches no data. Signed-in staff never see it —
// middleware sends them straight to /dashboard.

// Proposed prices, for Ethan's review. Shown only; there is no billing or
// checkout behind them.
export const PRICING = {
  pilotMonthly: 59,
  ongoingMonthly: 79,
  pilotMonths: 3,
};
const incGst = (n: number) => (n * 1.15).toFixed(2);

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-semibold uppercase tracking-[0.08em] text-lilac-700 sm:tracking-[0.12em]">{children}</p>;
}

const FEATURES = [
  { title: "Today", body: "Who's on, how many children are booked in each room and what needs a look, on one screen." },
  { title: "Weekly roster", body: "Plan the week by room. When someone's away, choose who covers and everyone sees the change." },
  { title: "Room checks", body: "Daily checks for each room, with who did them and when. Unfinished checks stand out." },
  { title: "Order list", body: "Rooms add what they need as they run low. Each request shows which room asked for it." },
];

export function PublicHome({ reviewMode = false }: { reviewMode?: boolean }) {
  return (
    <div className="min-h-screen bg-canvas text-charcoal">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:shadow">
        Skip to content
      </a>
      <SiteHeader />

      <main id="main">
        {/* ------------------------------ Hero ------------------------------ */}
        <section id="top" className="scroll-mt-16 px-5 pb-12 pt-12 text-center sm:px-8 sm:pt-16">
          <div className="mx-auto max-w-3xl">
            <Eyebrow>For early learning centres in Aotearoa New Zealand</Eyebrow>
            <h1 className="mt-4 text-[2.6rem] font-bold leading-[1.05] tracking-[-0.03em] text-charcoal [text-wrap:balance] sm:text-6xl">A calmer start to the centre day.</h1>
            <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-charcoal/80 sm:text-xl">
              Earlydesk brings your roster, room checks, tasks and orders into one place, so your team knows who&apos;s on and what needs doing.
            </p>
            <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <a href="#how-it-works" className="btn-primary min-h-[48px] px-6 text-base" data-cta="explore">
                Explore the sample centre
              </a>
              <a href="#demo" className="btn-secondary min-h-[48px] px-6 text-base" data-cta="demo">
                Book a demo
              </a>
            </div>
            <p className="mt-5 text-sm text-charcoal/70">
              Already on the team?{" "}
              <Link href="/login" className="rounded font-medium text-lilac-700 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lilac-700">
                Staff sign in
              </Link>
            </p>
          </div>
        </section>

        {/* -------------------------- How it works -------------------------- */}
        <section id="how-it-works" aria-labelledby="how-heading" className="scroll-mt-16 px-5 pb-16 sm:px-8">
          <div className="mx-auto max-w-6xl">
            <div className="mx-auto max-w-2xl text-center">
              <Eyebrow>How it works</Eyebrow>
              <h2 id="how-heading" className="mt-3 text-3xl font-bold tracking-[-0.02em] [text-wrap:balance] sm:text-4xl">
                Try the sample centre. No sign-in needed.
              </h2>
              <p className="mt-3 text-base text-charcoal/75 sm:text-lg">
                Click through a day at a made-up centre. See who&apos;s covering a room, finish a room check or add gloves to the next order. Nothing you do here is saved.
              </p>
            </div>
            <div className="mt-8">
              <ProductPreview />
            </div>

            <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {FEATURES.map((f) => (
                <li key={f.title} className="rounded-2xl border border-charcoal/10 bg-white p-5">
                  <p className="text-base font-semibold text-charcoal">{f.title}</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-charcoal/75">{f.body}</p>
                </li>
              ))}
            </ul>
            <p className="mt-5 text-center text-sm text-charcoal/70">Works in a web browser on the office computer, a room tablet or your phone.</p>
          </div>
        </section>

        {/* ----------------------------- Pricing ---------------------------- */}
        <section id="pricing" aria-labelledby="pricing-heading" className="scroll-mt-16 border-t border-charcoal/10 bg-white px-5 py-16 sm:px-8 sm:py-20">
          <div className="mx-auto max-w-5xl">
            <div className="mx-auto max-w-2xl text-center">
              <Eyebrow>Pricing</Eyebrow>
              <h2 id="pricing-heading" className="mt-3 text-3xl font-bold tracking-[-0.02em] [text-wrap:balance] sm:text-4xl">
                One plan per centre. All your staff included.
              </h2>
              <p className="mt-3 text-base text-charcoal/75 sm:text-lg">No per-person fees, so everyone on the team can use it.</p>
            </div>

            <div className="mt-10 grid overflow-hidden rounded-2xl border border-charcoal/10 bg-canvas lg:grid-cols-[1.05fr_1fr]" data-pricing>
              <div className="bg-white p-6 sm:p-8">
                <span className="inline-flex rounded-full bg-lilac-100 px-3 py-1 text-xs font-semibold text-charcoal">{PRICING.pilotMonths}-month pilot</span>
                <p className="mt-5 flex items-baseline gap-2">
                  <span className="text-5xl font-bold tracking-[-0.03em] text-charcoal" data-price="pilot">
                    NZ${PRICING.pilotMonthly}
                  </span>
                  <span className="text-base text-charcoal/75">+ GST per centre, per month</span>
                </p>
                <p className="mt-1 text-sm text-charcoal/65">NZ${incGst(PRICING.pilotMonthly)} including GST</p>
                <p className="mt-5 text-base text-charcoal/85">
                  for the first {PRICING.pilotMonths} months. Then <b className="font-semibold text-charcoal" data-price="ongoing">NZ${PRICING.ongoingMonthly} + GST per month</b> only if your centre chooses to carry on.
                </p>
                <a href="#demo" className="btn-primary mt-7 min-h-[48px] w-full px-6 text-base sm:w-auto">
                  Book a demo
                </a>
              </div>
              <div className="border-t border-charcoal/10 p-6 sm:p-8 lg:border-l lg:border-t-0">
                <p className="text-sm font-semibold text-charcoal">What&apos;s included</p>
                <ul className="mt-3 space-y-2.5 text-sm text-charcoal/85">
                  {[
                    "Every staff member at your centre",
                    "Today, weekly roster, room checks, tasks and the order list",
                    "Use it on computers, tablets and phones",
                  ].map((t) => (
                    <li key={t} className="flex gap-2.5">
                      <Tick />
                      {t}
                    </li>
                  ))}
                </ul>
                <p className="mt-6 text-sm font-semibold text-charcoal">How the pilot works</p>
                <ol className="mt-3 space-y-3 text-sm text-charcoal/85">
                  <Step n={1}>Use Earlydesk for {PRICING.pilotMonths} months at the pilot price.</Step>
                  <Step n={2}>Near the end, you decide whether to carry on.</Step>
                  <Step n={3}>
                    No automatic rollover. If you don&apos;t choose to continue, the pilot simply ends.
                  </Step>
                </ol>
              </div>
            </div>
          </div>
        </section>

        {/* ---------------------------- Our story --------------------------- */}
        <section id="story" aria-labelledby="story-heading" className="scroll-mt-16 bg-lilac-wash px-5 py-16 sm:px-8 sm:py-20">
          <div className="mx-auto grid max-w-5xl items-center gap-10 lg:grid-cols-[1.2fr_1fr]">
            <div>
              <Eyebrow>Our story</Eyebrow>
              <h2 id="story-heading" className="mt-3 text-3xl font-bold tracking-[-0.02em] [text-wrap:balance] sm:text-4xl">
                Built in a working centre in Waihi.
              </h2>
              <div className="mt-5 space-y-4 text-base leading-relaxed text-charcoal/85 sm:text-lg">
                <p>
                  Earlydesk grew out of the everyday work of running Beach Kids Waihi. Each tool started as a small problem in our own week.
                </p>
                <p>
                  When it was time to place an order, we needed to see which room had asked for what. So every request on the order list carries the name of the room that asked. The roster, room checks and tasks came about the same way.
                </p>
              </div>
            </div>
            <div className="rounded-2xl border border-charcoal/10 bg-white p-6">
              <p className="text-base font-semibold text-charcoal">Start alongside the software you already use</p>
              <p className="mt-2 text-sm leading-relaxed text-charcoal/80">
                Keep your current enrolment software for enrolments and attendance. Earlydesk runs on its own, so you can start with the roster, room checks, tasks and order list without changing anything else.
              </p>
            </div>
          </div>
        </section>

        {/* ---------------------------- Book a demo -------------------------- */}
        <section id="demo" aria-labelledby="demo-heading" className="scroll-mt-16 px-5 py-16 sm:px-8 sm:py-20">
          <div className="mx-auto grid max-w-5xl gap-10 lg:grid-cols-[1fr_1.1fr]">
            <div>
              <Eyebrow>Book a demo</Eyebrow>
              <h2 id="demo-heading" className="mt-3 text-3xl font-bold tracking-[-0.02em] [text-wrap:balance] sm:text-4xl">
                See it with your centre in mind.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-charcoal/80 sm:text-lg">
                Tell us a little about your centre and what takes up your team&apos;s time. We&apos;ll get in touch to find a time that suits.
              </p>
            </div>
            <div className="rounded-2xl border border-charcoal/10 bg-white p-6 sm:p-8">
              <DemoForm reviewMode={reviewMode} />
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-charcoal/10 bg-white px-5 py-10 sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Logo variant="full" height={24} />
            <p className="mt-3 text-sm text-charcoal/70">Made at Beach Kids Waihi, Aotearoa New Zealand.</p>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <a href="#how-it-works" className="font-medium text-charcoal/80 hover:text-charcoal">How it works</a>
            <a href="#pricing" className="font-medium text-charcoal/80 hover:text-charcoal">Pricing</a>
            <a href="#demo" className="font-medium text-charcoal/80 hover:text-charcoal">Book a demo</a>
            <Link href="/login" className="font-medium text-lilac-700 hover:underline">
              Staff sign in
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

function Tick() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-lilac-600" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 10.5l4 4 8-9" />
    </svg>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-lilac-100 text-xs font-semibold text-lilac-700">
        {n}
      </span>
      <span className="pt-0.5">{children}</span>
    </li>
  );
}
