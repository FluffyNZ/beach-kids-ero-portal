"use client";

// Design preview of the learning and whānau side of Earlydesk, which is in
// development. Nothing here is a working feature: there is no story
// editor, photo storage, curriculum tool or whānau feed behind it, and the
// paused Learning Stories area stays hidden in the staff app. The sample
// story, child and kaiako are fictional.

import { useState } from "react";
import { cn } from "@/lib/utils";
import { Pill, Segmented, Tag, focusRing } from "./site-ui";

const STORY = {
  title: "Where does the rain go?",
  kaiako: "Sophie, Kererū",
  body: [
    "After Tuesday's rain, Ava noticed puddles gathering at the low end of the sandpit. She fetched a spade and dug a long channel, then poured water in at the top to see where it would go.",
    "“It's going down the hill!” When the water soaked into the sand before it reached the end, she tried again, pressing the sides of the channel firm with her hands.",
  ],
  links: [
    { strand: "Exploration | Mana aotūroa", outcome: "Making sense of their worlds by generating and refining working theories" },
    { strand: "Exploration | Mana aotūroa", outcome: "Using a range of strategies for reasoning and problem solving" },
  ],
  next: ["Set up guttering and pipes in the sandpit so Kererū can test how water travels.", "On the next wet day, follow the rain around the playground together."],
};

/** Illustration of the sandpit channel. `crop` zooms to the shareable part. */
function SandpitScene({ crop, showCropFrame }: { crop: boolean; showCropFrame?: boolean }) {
  return (
    <svg viewBox={crop ? "20 50 352 220" : "0 0 480 300"} role="img" aria-label="Illustration: a child digging a channel in the sandpit as rainwater runs down it" className="block h-auto w-full">
      <rect width="480" height="300" fill="#E6EEF4" />
      <path d="M0 120 Q120 100 240 112 T480 104 V300 H0Z" fill="#B9D3A8" />
      <path d="M0 150 Q160 132 300 146 T480 140 V300 H0Z" fill="#E9D3A6" />
      <path d="M0 196 Q200 176 480 190 V300 H0Z" fill="#DDBF8A" opacity=".55" />
      {/* channel */}
      <path d="M70 168 C130 178 150 214 210 216 S300 196 330 238 S380 270 372 300" fill="none" stroke="#C9A66B" strokeWidth="22" strokeLinecap="round" />
      <path d="M70 168 C130 178 150 214 210 216 S300 196 330 238" fill="none" stroke="#7FB6D6" strokeWidth="11" strokeLinecap="round" />
      <ellipse cx="72" cy="166" rx="22" ry="9" fill="#7FB6D6" />
      {/* bucket */}
      <path d="M44 128 h40 l-6 34 h-28z" fill="#A393CB" />
      <rect x="42" y="124" width="44" height="7" rx="3" fill="#6D5FA6" />
      {/* child digging */}
      <circle cx="252" cy="140" r="17" fill="#8D5B3E" />
      <path d="M236 134 q16 -22 33 -2" fill="#3B2A22" />
      <rect x="232" y="155" width="40" height="44" rx="16" fill="#F4C75B" />
      <path d="M268 168 l26 22" stroke="#8D5B3E" strokeWidth="9" strokeLinecap="round" />
      <path d="M290 186 l18 26" stroke="#6B7A80" strokeWidth="5" strokeLinecap="round" />
      <path d="M302 208 l14 10 -8 9 -12 -10z" fill="#6B7A80" />
      <ellipse cx="252" cy="203" rx="28" ry="8" fill="#C9A66B" opacity=".6" />
      {/* second child at the edge (no photo permission) */}
      <g opacity=".95">
        <circle cx="440" cy="132" r="15" fill="#C68B62" />
        <rect x="422" y="146" width="36" height="46" rx="15" fill="#83C1CC" />
      </g>
      {/* rain drops */}
      {[[120, 40], [180, 70], [330, 50], [400, 80], [60, 90], [260, 30]].map(([x, y]) => (
        <path key={`${x}-${y}`} d={`M${x} ${y} l-4 10`} stroke="#7FB6D6" strokeWidth="3" strokeLinecap="round" />
      ))}
      {showCropFrame && (
        <g>
          <path d="M0 0 H480 V300 H0Z M20 50 V270 H372 V50Z" fill="#292735" opacity=".45" fillRule="evenodd" />
          <rect x="20" y="50" width="352" height="220" fill="none" stroke="#fff" strokeWidth="3" strokeDasharray="10 6" />
        </g>
      )}
    </svg>
  );
}

export function LearningPreview() {
  const [cropping, setCropping] = useState(false);
  const [cropped, setCropped] = useState(false);
  const [view, setView] = useState<"draft" | "whanau">("draft");

  return (
    <div data-learning-preview>
      <Segmented
        className="mb-4 lg:hidden"
        label="Choose a view"
        value={view}
        onChange={setView}
        options={[
          { id: "draft", label: "Kaiako draft" },
          { id: "whanau", label: "What whānau see" },
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:items-start">
        {/* ------------------------- Kaiako draft ------------------------- */}
        <div className={cn("overflow-hidden rounded-2xl border border-charcoal/10 bg-white shadow-[0_14px_36px_rgba(41,39,53,0.08)]", view !== "draft" && "hidden lg:block")} data-kaiako-draft>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-charcoal/10 px-5 py-3">
            <p className="text-sm font-semibold text-charcoal">Kaiako draft</p>
            <Pill tone="neutral">Draft · not shared</Pill>
          </div>
          <div className="p-5">
            <div className="overflow-hidden rounded-xl border border-charcoal/10">
              <SandpitScene crop={cropped && !cropping} showCropFrame={cropping} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {!cropping && (
                <button type="button" onClick={() => setCropping(true)} className="btn-secondary min-h-[44px]" data-crop>
                  {cropped ? "Change crop" : "Crop photo"}
                </button>
              )}
              {cropping && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setCropped(true);
                      setCropping(false);
                    }}
                    className="btn-primary min-h-[44px]"
                    data-apply-crop
                  >
                    Apply crop
                  </button>
                  <button type="button" onClick={() => setCropping(false)} className="btn-ghost min-h-[44px]">
                    Cancel
                  </button>
                </>
              )}
              <p className="min-w-0 flex-1 text-sm text-charcoal/75" aria-live="polite">
                {cropped ? "Only Ava is in the shared photo." : "Another child at the edge doesn't have photo permission. Crop them out before sharing."}
              </p>
            </div>

            <p className="mt-5 text-xl font-bold tracking-[-0.01em] text-charcoal">{STORY.title}</p>
            <div className="mt-2 space-y-2 text-[0.95rem] leading-relaxed text-charcoal/85">
              {STORY.body.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>

            <p className="mt-5 text-sm font-semibold text-charcoal">Te Whāriki</p>
            <ul className="mt-2 space-y-1.5">
              {STORY.links.map((l) => (
                <li key={l.outcome} className="rounded-lg bg-lilac-50 px-3 py-2 text-sm">
                  <span className="block text-xs font-medium text-lilac-700">{l.strand}</span>
                  <span className="block text-charcoal">{l.outcome}</span>
                </li>
              ))}
            </ul>

            <p className="mt-5 text-sm font-semibold text-charcoal">What Kererū could explore next</p>
            <ul className="mt-2 space-y-1.5 text-sm text-charcoal/85">
              {STORY.next.map((n) => (
                <li key={n} className="flex gap-2">
                  <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-lilac-400" />
                  {n}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-charcoal/60">Added to Kererū&apos;s room plan as ideas, not set tasks.</p>
          </div>
        </div>

        {/* ------------------------- Whānau view -------------------------- */}
        <div className={cn("mx-auto w-full max-w-[22rem]", view !== "whanau" && "hidden lg:block")} data-whanau-view>
          <p className="mb-2 hidden text-center text-sm font-semibold text-charcoal lg:block">What Ava&apos;s whānau would see</p>
          <div className="rounded-[2.2rem] border-[10px] border-charcoal bg-canvas p-3 shadow-[0_18px_40px_rgba(41,39,53,0.18)]">
            <div className="mx-auto mb-3 h-1.5 w-16 rounded-full bg-charcoal/20" aria-hidden="true" />
            <div className="flex items-center justify-between px-1">
              <p className="text-sm font-semibold text-charcoal">Ava&apos;s learning</p>
              <Tag tone="lilac">Private</Tag>
            </div>
            <p className="px-1 text-xs text-charcoal/65">Shared with Ava&apos;s whānau only</p>

            <article className="mt-3 overflow-hidden rounded-2xl border border-charcoal/10 bg-white">
              {cropped ? (
                <SandpitScene crop />
              ) : (
                <div className="flex aspect-[1.6] items-center justify-center bg-status-attentionBg/70 px-5 text-center text-xs text-charcoal" data-photo-held>
                  Photo held back: another child in it can&apos;t be shared. Crop it in the draft first.
                </div>
              )}
              <div className="p-3.5">
                <p className="text-xs text-charcoal/60">{STORY.kaiako} · Thursday</p>
                <p className="mt-1 text-base font-bold text-charcoal">{STORY.title}</p>
                <p className="mt-1 text-sm leading-relaxed text-charcoal/85">{STORY.body[0]}</p>
                <p className="mt-2 text-xs font-medium text-lilac-700">Exploration | Mana aotūroa</p>
                <p className="mt-2 rounded-lg bg-canvas px-2.5 py-2 text-xs text-charcoal/80">
                  <b className="font-semibold text-charcoal">Next:</b> {STORY.next[0]}
                </p>
              </div>
            </article>
            <p className="mt-3 px-1 text-[0.7rem] leading-snug text-charcoal/60">Not on Facebook or Instagram. Each photo follows every pictured child&apos;s permissions.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Five parts of the learning vision, with a small PGC walkthrough. */
export function LearningVision() {
  const [pgc, setPgc] = useState(0);
  const PGC = [
    { label: "Goal", body: "Aroha sets a goal: use more te reo Māori in everyday routines with the babies." },
    { label: "Learning", body: "She records a te reo course and a team kōrero about waiata at kai time." },
    { label: "Reflection", body: "She adds a reflection and a short video of a nappy-change waiata as evidence." },
    { label: "Mentor", body: "Her mentor reads it, adds a comment and they agree what to try next term." },
  ];
  const ITEMS = [
    { title: "Learning stories and portfolios", body: "Stories, observations and photos that show a child's learning over time." },
    { title: "Planning and curriculum", body: "Individual and room planning linked to Te Whāriki, with next steps shaped by what kaiako notice." },
    { title: "Private whānau newsfeed", body: "Families follow the stories and centre updates shared with them. Private, respectful of each child's permissions and separate from public social media." },
    { title: "Photo library and editing", body: "Organise centre photos, crop or edit them, and choose what goes into a story or out to whānau." },
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-3" data-learning-vision>
      <ul className="grid gap-4 sm:grid-cols-2 lg:col-span-2">
        {ITEMS.map((i) => (
          <li key={i.title} className="rounded-2xl border border-charcoal/10 bg-white/80 p-5">
            <p className="text-base font-semibold text-charcoal">{i.title}</p>
            <p className="mt-1.5 text-sm leading-relaxed text-charcoal/80">{i.body}</p>
          </li>
        ))}
      </ul>
      <div className="rounded-2xl border border-charcoal/10 bg-white p-5" data-pgc>
        <p className="text-base font-semibold text-charcoal">Professional development and PGC</p>
        <p className="mt-1.5 text-sm leading-relaxed text-charcoal/80">A home for each kaiako&apos;s Professional Growth Cycle, from goal to mentor conversation.</p>
        <ol className="mt-4 grid grid-cols-4 gap-1" aria-label="Growth cycle steps">
          {PGC.map((p, i) => (
            <li key={p.label}>
              <button
                type="button"
                aria-current={pgc === i ? "step" : undefined}
                onClick={() => setPgc(i)}
                className={cn("min-h-[44px] w-full rounded-lg px-1 text-xs font-medium", focusRing, pgc === i ? "bg-charcoal text-white" : "bg-lilac-50 text-charcoal hover:bg-lilac-100")}
              >
                {p.label}
              </button>
            </li>
          ))}
        </ol>
        <p className="mt-3 min-h-[4.5rem] text-sm leading-relaxed text-charcoal" aria-live="polite" data-pgc-step>
          {PGC[pgc].body}
        </p>
        <p className="mt-3 border-t border-charcoal/10 pt-3 text-xs leading-relaxed text-charcoal/65">
          Staff profiles already have a growth area for cycles and goals. This would add professional learning records, reflections, evidence and mentor reviews.
        </p>
      </div>
    </div>
  );
}
