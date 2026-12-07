"use client";

import { useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { SaveStatus, FormError, useSaveState } from "@/components/ui/save-status";
import { cn } from "@/lib/utils";
import { ACTION_PRIORITY_LABEL } from "@/lib/constants";
import { createAction, updateAction } from "@/lib/actions/actions";
import { TASK_LIMITS, TASK_PRIORITIES, validateTask, type TaskFieldErrors, type TaskInput } from "@/lib/tasks/validate";
import type { CriterionOption, TaskRow } from "@/lib/tasks/types";

/**
 * Add or edit an ERO follow-up. From the Tasks page you choose the
 * criterion; from a criterion page it's fixed to that criterion. Either way
 * it saves to the same `actions` table.
 */
export function TaskForm({
  open,
  onClose,
  onSaved,
  task,
  criterion,
  criterionOptions,
  ownerSuggestions = [],
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (id: string, mode: "created" | "updated") => void;
  /** Set when editing. */
  task?: TaskRow | null;
  /** Fixed criterion (criterion page). */
  criterion?: { id: string; code: string; title: string } | null;
  /** Picker choices (Tasks page). */
  criterionOptions?: CriterionOption[];
  ownerSuggestions?: string[];
}) {
  if (!open) return null;
  return (
    <Modal open onClose={onClose} title={task ? "Edit task" : "Add ERO follow-up"}>
      <TaskFormBody
        onClose={onClose}
        onSaved={onSaved}
        task={task ?? null}
        criterion={criterion ?? null}
        criterionOptions={criterionOptions ?? []}
        ownerSuggestions={ownerSuggestions}
      />
    </Modal>
  );
}

function TaskFormBody({
  onClose,
  onSaved,
  task,
  criterion,
  criterionOptions,
  ownerSuggestions,
}: {
  onClose: () => void;
  onSaved: (id: string, mode: "created" | "updated") => void;
  task: TaskRow | null;
  criterion: { id: string; code: string; title: string } | null;
  criterionOptions: CriterionOption[];
  ownerSuggestions: string[];
}) {
  const router = useRouter();
  const uid = useId();
  const editing = Boolean(task);
  const fixedCriterion = task?.criterion ?? criterion;

  const [criterionId, setCriterionId] = useState<string>(fixedCriterion?.id ?? "");
  const [criterionSearch, setCriterionSearch] = useState("");
  const [description, setDescription] = useState(task?.description ?? "");
  const [owner, setOwner] = useState(task?.owner ?? "");
  const [dueDate, setDueDate] = useState(task?.dueDate ?? "");
  const [priority, setPriority] = useState<TaskInput["priority"]>(task?.priority ?? "medium");
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<TaskFieldErrors>({});
  const save = useSaveState();

  const input: TaskInput = { description, owner, dueDate: dueDate || null, priority };
  const needsCriterion = !fixedCriterion;
  const errors: TaskFieldErrors = submitted
    ? { ...serverErrors, ...validateTask(input, { criterionId, requireCriterion: needsCriterion }) }
    : {};

  const dirty = () => {
    setServerErrors({});
    save.markDirty();
  };

  const grouped = useMemo(() => {
    const term = criterionSearch.trim().toLowerCase();
    const matches = criterionOptions.filter(
      (c) => !term || c.code.toLowerCase().includes(term) || c.title.toLowerCase().includes(term) || c.id === criterionId
    );
    const groups = new Map<string, CriterionOption[]>();
    matches.forEach((c) => {
      const key = c.sectionName || "Other";
      groups.set(key, [...(groups.get(key) ?? []), c]);
    });
    return Array.from(groups.entries());
  }, [criterionOptions, criterionSearch, criterionId]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    const local = validateTask(input, { criterionId, requireCriterion: needsCriterion });
    if (Object.keys(local).length > 0) {
      save.setState("error");
      save.setError("Check the highlighted fields.");
      return;
    }
    let savedId = "";
    const ok = await save.run(async () => {
      const res = editing ? await updateAction(task!.id, input) : await createAction(criterionId, input);
      if (!res.success) {
        setServerErrors(res.fieldErrors ?? {});
        throw new Error(res.error);
      }
      savedId = res.id;
    });
    if (ok) {
      router.refresh();
      onSaved(savedId, editing ? "updated" : "created");
    }
  }

  const field = (name: keyof TaskFieldErrors) =>
    errors[name] ? { "aria-invalid": true as const, "aria-describedby": `${uid}-${name}-error` } : {};
  const inputClass = (name: keyof TaskFieldErrors) => cn("input", errors[name] && "border-status-action focus:border-status-action");
  const showFormError = save.error && !(save.error === "Check the highlighted fields." && Object.keys(errors).length === 0);

  return (
    <form className="flex flex-col gap-5" onSubmit={onSubmit} noValidate>
      {fixedCriterion ? (
        <div className="rounded-xl bg-lilac-50 px-3.5 py-2.5 text-sm text-charcoal">
          <span className="font-medium">ERO {fixedCriterion.code}</span>
          <span className="text-charcoal/70"> — {fixedCriterion.title}</span>
        </div>
      ) : (
        <div>
          <label htmlFor={`${uid}-criterion`} className="mb-1.5 block text-sm font-medium text-charcoal">
            ERO criterion
          </label>
          <p className="mb-2 text-sm text-charcoal/70">Every task in Earlydesk is a follow-up on one ERO criterion.</p>
          {criterionOptions.length > 12 && (
            <input
              type="search"
              aria-label="Find a criterion"
              placeholder="Find by code or title, e.g. HS12"
              className="input mb-2"
              value={criterionSearch}
              onChange={(e) => setCriterionSearch(e.target.value)}
            />
          )}
          <select
            id={`${uid}-criterion`}
            className={inputClass("criterion")}
            value={criterionId}
            onChange={(e) => {
              setCriterionId(e.target.value);
              dirty();
            }}
            {...field("criterion")}
          >
            <option value="">Choose a criterion…</option>
            {grouped.map(([section, options]) => (
              <optgroup key={section} label={section}>
                {options.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.title}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {grouped.length === 0 && <p className="mt-1.5 text-sm text-charcoal/70">No criteria match “{criterionSearch}”.</p>}
          <FieldError id={`${uid}-criterion-error`} message={errors.criterion} />
        </div>
      )}

      <div>
        <label htmlFor={`${uid}-description`} className="mb-1.5 block text-sm font-medium text-charcoal">
          What needs doing
        </label>
        <textarea
          id={`${uid}-description`}
          className={cn(inputClass("description"), "min-h-[96px]")}
          maxLength={TASK_LIMITS.description}
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            dirty();
          }}
          {...field("description")}
        />
        <p className="mt-1.5 text-sm text-charcoal/70">The first line is used as the task title.</p>
        <FieldError id={`${uid}-description-error`} message={errors.description} />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`${uid}-owner`} className="mb-1.5 block text-sm font-medium text-charcoal">
            Responsible
          </label>
          <input
            id={`${uid}-owner`}
            className={inputClass("owner")}
            list={`${uid}-owners`}
            maxLength={TASK_LIMITS.owner}
            value={owner}
            onChange={(e) => {
              setOwner(e.target.value);
              dirty();
            }}
            {...field("owner")}
          />
          <datalist id={`${uid}-owners`}>
            {ownerSuggestions.map((o) => (
              <option key={o} value={o} />
            ))}
          </datalist>
          <FieldError id={`${uid}-owner-error`} message={errors.owner} />
        </div>
        <div>
          <label htmlFor={`${uid}-due`} className="mb-1.5 block text-sm font-medium text-charcoal">
            Due date (optional)
          </label>
          <input
            id={`${uid}-due`}
            type="date"
            className={inputClass("dueDate")}
            value={dueDate}
            onChange={(e) => {
              setDueDate(e.target.value);
              dirty();
            }}
            {...field("dueDate")}
          />
          <FieldError id={`${uid}-dueDate-error`} message={errors.dueDate} />
        </div>
      </div>

      <div>
        <label htmlFor={`${uid}-priority`} className="mb-1.5 block text-sm font-medium text-charcoal">
          Priority
        </label>
        <select
          id={`${uid}-priority`}
          className={cn(inputClass("priority"), "sm:max-w-[50%]")}
          value={priority}
          onChange={(e) => {
            setPriority(e.target.value as TaskInput["priority"]);
            dirty();
          }}
        >
          {TASK_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {ACTION_PRIORITY_LABEL[p]}
            </option>
          ))}
        </select>
      </div>

      {showFormError && <FormError message={save.error} />}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-charcoal/10 pt-4">
        <SaveStatus state={save.state} />
        <div className="ml-auto flex gap-2">
          <button type="button" className="btn-secondary whitespace-nowrap" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary whitespace-nowrap" disabled={save.state === "saving"}>
            {editing ? "Save changes" : "Add task"}
          </button>
        </div>
      </div>
    </form>
  );
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1.5 text-sm font-medium text-status-action">
      {message}
    </p>
  );
}
