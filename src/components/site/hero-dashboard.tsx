// The fictional centre dashboard beside the homepage headline. Static
// markup only: a picture of the product, built from the same pieces as the
// staff dashboard, with made-up numbers.
import { EarlydeskMark, Pill, RoomBadge } from "./site-ui";
import { ROOMS, SAMPLE_CENTRE, SAMPLE_DATE } from "./sample-centre";

const ON_NOW: Record<string, number> = { piwakawaka: 3, tui: 1, kereru: 3 };
const NEEDED: Record<string, number> = { piwakawaka: 2, tui: 2, kereru: 3 };

export function HeroDashboard() {
  return (
    <figure
      aria-label="A sample Earlydesk dashboard for a fictional centre"
      className="overflow-hidden rounded-2xl border border-charcoal/10 bg-white text-left shadow-[0_1px_2px_rgba(41,39,53,0.05),0_20px_48px_rgba(41,39,53,0.12)]"
    >
      <div className="flex">
        <div aria-hidden="true" className="hidden w-40 shrink-0 border-r border-charcoal/10 bg-white px-3 py-4 xl:block">
          <div className="flex items-center gap-2 px-1.5">
            <EarlydeskMark className="h-5 w-5" />
            <span className="text-xs font-semibold text-charcoal">{SAMPLE_CENTRE}</span>
          </div>
          <ul className="mt-5 space-y-0.5 text-[0.8rem]">
            {["Home", "Children", "Staff & roster", "Fees", "Records", "Email"].map((l, i) => (
              <li key={l} className={i === 0 ? "rounded-md bg-lilac-100 px-2.5 py-1.5 font-medium text-charcoal" : "px-2.5 py-1.5 text-charcoal/65"}>
                {l}
              </li>
            ))}
          </ul>
        </div>

        <div aria-hidden="true" className="min-w-0 flex-1 bg-canvas/70 p-4 sm:p-5">
          <p className="text-lg font-semibold tracking-tight text-charcoal">Good morning</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-charcoal/70">
            {SAMPLE_DATE}
            <span>·</span>
            <span className="inline-flex items-center gap-1 font-medium text-charcoal">
              <span className="h-1.5 w-1.5 rounded-full bg-lilac-400" />
              {SAMPLE_CENTRE}
            </span>
          </p>

          <div className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-charcoal/10 bg-charcoal/10 sm:grid-cols-4">
            {[
              ["Children booked", "46"],
              ["Staff rostered", "9"],
              ["Rooms operating", "3 of 3"],
              ["Needs attention", "3"],
            ].map(([l, v]) => (
              <div key={l} className="bg-white px-3 py-2.5">
                <p className="text-[0.7rem] text-charcoal/65">{l}</p>
                <p className="mt-0.5 text-xl font-semibold leading-none tracking-tight text-charcoal">{v}</p>
              </div>
            ))}
          </div>

          <div className="mt-3 overflow-hidden rounded-xl border border-charcoal/10 bg-white">
            <p className="border-b border-charcoal/10 px-3 py-2 text-xs font-semibold text-charcoal">Rooms right now</p>
            <ul className="divide-y divide-charcoal/10">
              {ROOMS.map((r) => {
                const short = ON_NOW[r.id] < NEEDED[r.id];
                return (
                  <li key={r.id} className="flex items-center gap-2.5 px-3 py-2">
                    <RoomBadge name={r.name} small />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[0.8rem] font-semibold text-charcoal">{r.name}</span>
                      <span className="block text-[0.7rem] text-charcoal/65">
                        {r.booked} children · {ON_NOW[r.id]} kaiako
                      </span>
                    </span>
                    {short ? <Pill tone="action">Needs cover</Pill> : <Pill tone="ready">Ratio met</Pill>}
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="mt-3 overflow-hidden rounded-xl border border-charcoal/10 bg-white">
            <p className="border-b border-charcoal/10 px-3 py-2 text-xs font-semibold text-charcoal">Needs attention</p>
            <ul className="divide-y divide-charcoal/10 text-[0.75rem]">
              {[
                ["bg-status-action", "Grace is off sick: Tūī needs cover from 7:30am"],
                ["bg-status-attention", "Kererū room check isn't signed off"],
                ["bg-lilac-400", "4 family statements ready to review"],
              ].map(([dot, text]) => (
                <li key={text} className="flex items-start gap-2 px-3 py-2 text-charcoal">
                  <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
                  {text}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      <figcaption className="sr-only">Fictional sample data.</figcaption>
    </figure>
  );
}
