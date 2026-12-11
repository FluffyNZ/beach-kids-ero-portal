"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { sanitizeRichHtml } from "@/lib/email-design/sanitize";

export type RichTextHandle = {
  /** Runs a formatting command on the current selection in this field. */
  exec: (command: string, value?: string) => void;
  /** Wraps the saved selection in a link (or removes links). */
  link: (href: string | null) => void;
  /** Remembers the selection (before a toolbar input takes focus). */
  saveSelection: () => void;
  hasSelection: () => boolean;
  insertText: (text: string) => void;
  focus: () => void;
};

/** An editable heading or paragraph. The browser's own editing is used for
 * typing and formatting; what comes out is cleaned before it's kept. Pasted
 * text arrives as plain text so formatting from Word or web pages can't
 * sneak in. */
export const RichText = forwardRef<
  RichTextHandle,
  {
    html: string;
    inline?: boolean;
    style: React.CSSProperties;
    className?: string;
    label: string;
    onChange: (html: string) => void;
    onFocus: () => void;
  }
>(function RichText({ html, inline = false, style, className, label, onChange, onFocus }, ref) {
  const el = useRef<HTMLDivElement>(null);
  const saved = useRef<Range | null>(null);
  const lastEmitted = useRef<string | null>(null);

  // Only overwrite the field when the change came from outside (undo, a
  // template) — never while typing, which would move the cursor.
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    if (html !== lastEmitted.current && node.innerHTML !== html) node.innerHTML = html;
  }, [html]);

  const emit = () => {
    const node = el.current;
    if (!node) return;
    lastEmitted.current = node.innerHTML;
    onChange(node.innerHTML);
  };

  const restore = () => {
    const node = el.current;
    if (!node) return;
    node.focus();
    if (saved.current) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(saved.current);
    }
  };

  useImperativeHandle(ref, () => ({
    exec(command, value) {
      restore();
      try {
        document.execCommand("styleWithCSS", false, command === "foreColor" ? "true" : "false");
        document.execCommand(command, false, value);
      } catch {
        /* unsupported command: ignore */
      }
      emit();
    },
    link(href) {
      restore();
      if (href) document.execCommand("createLink", false, href);
      else document.execCommand("unlink");
      emit();
    },
    saveSelection() {
      const sel = window.getSelection();
      if (sel && sel.rangeCount && el.current?.contains(sel.anchorNode)) saved.current = sel.getRangeAt(0).cloneRange();
    },
    hasSelection() {
      const sel = window.getSelection();
      const r = saved.current ?? (sel && sel.rangeCount ? sel.getRangeAt(0) : null);
      return Boolean(r && !r.collapsed && el.current?.contains(r.commonAncestorContainer));
    },
    insertText(text) {
      restore();
      document.execCommand("insertText", false, text);
      emit();
    },
    focus() {
      el.current?.focus();
    },
  }));

  return (
    <div
      ref={el}
      role="textbox"
      aria-label={label}
      aria-multiline={!inline}
      contentEditable
      suppressContentEditableWarning
      spellCheck
      className={`outline-none ${className ?? ""}`}
      style={style}
      onFocus={() => {
        try {
          document.execCommand("defaultParagraphSeparator", false, "p");
        } catch {
          /* older browsers */
        }
        onFocus();
      }}
      onInput={emit}
      onBlur={() => {
        const node = el.current;
        if (!node) return;
        const clean = sanitizeRichHtml(node.innerHTML, { inlineOnly: inline });
        if (clean !== node.innerHTML) node.innerHTML = clean;
        lastEmitted.current = clean;
        onChange(clean);
      }}
      onKeyUp={() => {
        const sel = window.getSelection();
        if (sel && sel.rangeCount && el.current?.contains(sel.anchorNode)) saved.current = sel.getRangeAt(0).cloneRange();
      }}
      onMouseUp={() => {
        const sel = window.getSelection();
        if (sel && sel.rangeCount && el.current?.contains(sel.anchorNode)) saved.current = sel.getRangeAt(0).cloneRange();
      }}
      onKeyDown={(e) => {
        if (inline && e.key === "Enter") e.preventDefault();
      }}
      onPaste={(e) => {
        e.preventDefault();
        const text = e.clipboardData.getData("text/plain");
        document.execCommand("insertText", false, inline ? text.replace(/\s*\n\s*/g, " ") : text);
        emit();
      }}
    />
  );
});
