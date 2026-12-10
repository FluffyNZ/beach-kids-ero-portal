import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { DemoForm } from "./demo-form";
import { HeroDashboard } from "./hero-dashboard";
import { LearningPreview, LearningVision } from "./learning-preview";
import { Pricing } from "./pricing";
import { ProductPreview } from "./product-preview";
import { SiteHeader } from "./site-header";
import { Eyebrow, InDevelopment } from "./site-ui";

// The public homepage at earlydesk.nz for signed-out visitors. Static: it
// reads no cookies and fetches no data — every example uses the fictional
// sample centre. Signed-in staff never see it: middleware sends them
// straight to /dashboard.

const h2 = "text-[2rem] font-bold leading-[1.1] tracking-[-0.025em] text-charcoal [text-wrap:balance] sm:text-[2.6rem]";
const lead = "mt-4 text-lg leading-relaxed text-charcoal/80";

export function PublicHome({ reviewMode = false }: { reviewMode?: boolean }) {
  return (
    <div className="min-h-screen bg-canvas text-charcoal">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:shadow">
        Skip to content
      </a>
      <SiteHeader />

      <main id="main">
        {/* ------------------------------- Hero ------------------------------- */}
        <section id="top" className="scroll-mt-16 overflow-hidden px-5 pb-16 pt-10 sm:px-8 sm:pt-16 lg:pb-24">
          <div className="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] lg:gap-14">
            <div>
              <Eyebrow>Early learning centre management software | Aotearoa New Zealand</Eyebrow>
              <h1 className="mt-4 text-[2.9rem] font-bold leading-[1.02] tracking-[-0.035em] text-charcoal [text-wrap:balance] sm:text-[4.1rem]">From the office to the sandpit.</h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-charcoal/80 sm:text-xl">
                Bring enrolments, attendance, staffing, fees and compliance together in one workspace. We&apos;re also building a home for learning stories, curriculum planning and the moments kaiako share with whānau.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <a href="#platform" className="btn-primary min-h-[52px] px-7 text-base" data-cta="explore">
                  Explore Earlydesk
                </a>
                <a href="#demo" className="btn-secondary min-h-[52px] px-7 text-base" data-cta="demo">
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
            <div className="relative">
              <div aria-hidden="true" className="absolute -inset-x-10 -inset-y-8 -z-0 rounded-[3rem] bg-lilac-wash lg:-right-24" />
              <div className="relative">
                <HeroDashboard />
                <p className="mt-3 text-center text-xs text-charcoal/60">A fictional centre. All names and numbers are made up.</p>
              </div>
            </div>
          </div>
        </section>

        {/* ----------------------------- Platform ----------------------------- */}
        <section id="platform" aria-labelledby="platform-heading" className="scroll-mt-16 border-t border-charcoal/10 bg-white px-5 py-16 sm:px-8 sm:py-24">
          <div className="mx-auto max-w-7xl">
            <div className="mx-auto max-w-2xl text-center">
              <Eyebrow>Platform</Eyebrow>
              <h2 id="platform-heading" className={`mt-3 ${h2}`}>
                What Earlydesk does today
              </h2>
              <p className={lead}>Pick an area and try one real task at a made-up centre. Nothing you do here is saved.</p>
            </div>
            <div className="mt-10">
              <ProductPreview />
            </div>
          </div>
        </section>

        {/* ------------------------- Learning & whānau ------------------------ */}
        <section id="learning" aria-labelledby="learning-heading" className="scroll-mt-16 bg-lilac-wash px-5 py-16 sm:px-8 sm:py-24">
          <div className="mx-auto max-w-7xl">
            <div className="max-w-3xl">
              <div className="flex flex-wrap items-center gap-3">
                <Eyebrow>Learning & whānau</Eyebrow>
                <InDevelopment />
              </div>
              <h2 id="learning-heading" className={`mt-3 ${h2}`}>
                One small discovery. A story worth sharing.
              </h2>
              <p className={lead}>
                A child digs a channel in the sandpit to see where the rainwater goes. Here&apos;s how a kaiako could choose and crop a photo, write the story, connect it to Te Whāriki, plan what the room explores next and share it privately with whānau.
              </p>
            </div>
            <div className="mt-10">
              <LearningPreview />
            </div>

            <h3 className="mt-16 text-2xl font-bold tracking-[-0.02em] text-charcoal">Where the learning side of Earlydesk is heading</h3>
            <div className="mt-6">
              <LearningVision />
            </div>
            <p className="mt-6 text-sm text-charcoal/75">These are design previews of features in development. They aren&apos;t available yet and don&apos;t have a launch date.</p>
          </div>
        </section>

        {/* ------------------------------ Pricing ----------------------------- */}
        <section id="pricing" aria-labelledby="pricing-heading" className="scroll-mt-16 px-5 py-16 sm:px-8 sm:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="mx-auto max-w-2xl text-center">
              <Eyebrow>Pricing</Eyebrow>
              <h2 id="pricing-heading" className={`mt-3 ${h2}`}>
                Three plans, priced per centre
              </h2>
              <p className={lead}>Every room and every staff member at the centre is included.</p>
            </div>
            <div className="mt-12">
              <Pricing />
            </div>
          </div>
        </section>

        {/* ----------------------------- Our story ---------------------------- */}
        <section id="story" aria-labelledby="story-heading" className="scroll-mt-16 border-t border-charcoal/10 bg-white px-5 py-16 sm:px-8 sm:py-24">
          <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-center">
            <div>
              <Eyebrow>Our story</Eyebrow>
              <h2 id="story-heading" className={`mt-3 ${h2}`}>
                Built in a working centre in Waihi
              </h2>
              <div className="mt-5 space-y-4 text-lg leading-relaxed text-charcoal/85">
                <p>Earlydesk grew out of the everyday work of running Beach Kids Waihi.</p>
                <p>
                  On a busy morning the manager is sorting cover for someone who&apos;s off sick, a kaiako needs to check a child&apos;s permission before a walk, and the office is getting family statements ready. Each of those jobs needed the same people, rooms and families, so we built one place for all of them.
                </p>
              </div>
            </div>
            <ul className="space-y-3" aria-label="One morning at the centre">
              {[
                ["In the office", "Sorting cover so every room stays in ratio."],
                ["In the room", "Checking a child's permission before the walk."],
                ["At the desk", "Getting family statements ready to send."],
              ].map(([where, what]) => (
                <li key={where} className="flex items-start gap-4 rounded-2xl border border-charcoal/10 bg-canvas p-5">
                  <span aria-hidden="true" className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-lilac-400" />
                  <span>
                    <span className="block text-sm font-semibold text-charcoal">{where}</span>
                    <span className="block text-base text-charcoal/80">{what}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ---------------------------- Book a demo --------------------------- */}
        <section id="demo" aria-labelledby="demo-heading" className="scroll-mt-16 bg-charcoal px-5 py-16 text-white sm:px-8 sm:py-24">
          <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start">
            <div>
              <p className="text-sm font-medium text-lilac-200">Book a demo</p>
              <h2 id="demo-heading" className="mt-3 text-[2rem] font-bold leading-[1.1] tracking-[-0.025em] text-white [text-wrap:balance] sm:text-[2.6rem]">
                See how Earlydesk could work at your centre
              </h2>
              <p className="mt-4 text-lg leading-relaxed text-white/80">Tell us a little about your centre and what you&apos;d most like to simplify. We&apos;ll be in touch to find a time.</p>
            </div>
            <div className="rounded-2xl bg-white p-6 text-charcoal sm:p-8">
              <DemoForm reviewMode={reviewMode} />
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-canvas px-5 py-10 sm:px-8">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Logo variant="full" height={24} />
            <p className="mt-3 text-sm text-charcoal/70">Made at Beach Kids Waihi, Aotearoa New Zealand.</p>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <a href="#platform" className="font-medium text-charcoal/80 hover:text-charcoal">Platform</a>
            <a href="#learning" className="font-medium text-charcoal/80 hover:text-charcoal">Learning &amp; whānau</a>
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
