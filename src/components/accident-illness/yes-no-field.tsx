"use client";

/** A tri-state Yes / No / Not recorded control, submitted as a hidden radio
 * group. Deliberately three states, not two — an unanswered field on the
 * real paper form should stay honestly "not recorded" rather than being
 * forced to a default of "No". */
export function YesNoField({
  name,
  label,
  defaultValue,
}: {
  name: string;
  label: string;
  defaultValue?: boolean | null;
}) {
  const defaultOption = defaultValue === true ? "yes" : defaultValue === false ? "no" : "";

  return (
    <div>
      <p className="label" id={`${name}-label`}>{label}</p>
      <div role="radiogroup" aria-labelledby={`${name}-label`} className="flex gap-1.5">
        {[
          { value: "", text: "Not recorded" },
          { value: "yes", text: "Yes" },
          { value: "no", text: "No" },
        ].map((opt) => (
          <label
            key={opt.value || "blank"}
            className="flex min-h-[40px] flex-1 cursor-pointer items-center justify-center rounded-xl border border-charcoal/15 bg-white px-2 text-center text-sm font-medium text-charcoal/70 transition-colors has-[:checked]:border-charcoal has-[:checked]:bg-lilac-100 has-[:checked]:text-charcoal has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-charcoal/30"
          >
            <input type="radio" name={name} value={opt.value} defaultChecked={defaultOption === opt.value} className="sr-only" />
            {opt.text}
          </label>
        ))}
      </div>
    </div>
  );
}
