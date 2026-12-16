"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { photoPermissions, searchChildrenForPhoto, uploadEmailImage, type PhotoChild } from "@/lib/actions/email-design";
import type { DesignPhotoUse, Photo, PhotoPeople } from "@/lib/email-design/model";
import { cn } from "@/lib/utils";

const MAX_WIDTH = 1200;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith("data:") && !src.startsWith("blob:")) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("That photo couldn't be opened."));
    img.src = src;
  });
}

/** Draws part of an image into a JPEG no wider than 1200px (phone photos
 * are huge; this keeps emails quick to open). */
async function toJpeg(img: HTMLImageElement, sx: number, sy: number, sw: number, sh: number): Promise<{ blob: Blob; width: number; height: number }> {
  const scale = Math.min(1, MAX_WIDTH / sw);
  const width = Math.max(1, Math.round(sw * scale));
  const height = Math.max(1, Math.round(sh * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't prepare photos.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.86));
  if (!blob) throw new Error("The photo couldn't be prepared.");
  return { blob, width, height };
}

/** The middle of an image at width/height `aspect` (the whole image when null). */
export function centreCrop(w: number, h: number, aspect: number | null): { sx: number; sy: number; sw: number; sh: number } {
  if (!aspect || !(w > 0 && h > 0)) return { sx: 0, sy: 0, sw: w, sh: h };
  if (w / h > aspect) {
    const sw = Math.round(h * aspect);
    return { sx: Math.round((w - sw) / 2), sy: 0, sw, sh: h };
  }
  const sh = Math.round(w / aspect);
  return { sx: 0, sy: Math.round((h - sh) / 2), sw: w, sh };
}

/** Resizes, uploads and returns the new photo details. GIFs go up as they
 * are. With `aspect` (width/height) the middle is cropped to that shape,
 * e.g. 3:4 for "Three photos"; Reposition changes which part shows. */
export async function uploadPhotoFile(file: Blob, name = "photo", aspect: number | null = null): Promise<Pick<Photo, "src" | "path" | "width" | "height">> {
  if (!/^image\//.test(file.type)) throw new Error("That file isn't a photo. Choose a JPEG, PNG, GIF or WebP image.");
  let blob: Blob = file;
  let width: number | null = null;
  let height: number | null = null;
  if (file.type !== "image/gif" || aspect) {
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url);
      const c = centreCrop(img.naturalWidth, img.naturalHeight, aspect);
      const out = await toJpeg(img, c.sx, c.sy, c.sw, c.sh);
      blob = out.blob;
      width = out.width;
      height = out.height;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const fd = new FormData();
  fd.append("file", new File([blob], `${name}.${blob.type === "image/gif" ? "gif" : "jpg"}`, { type: blob.type }));
  const res = await uploadEmailImage(fd);
  if (!res.success) throw new Error(res.error);
  return { src: res.src, path: res.path, width, height };
}

/** The photo as it looks in the email, or an "Add a photo" placeholder. */
export function PhotoView({
  photo,
  label,
  busy,
  onPick,
  ratio = 0.6,
  onGallery,
}: {
  photo: Photo;
  label: string;
  busy: boolean;
  onPick: (file: File) => void;
  ratio?: number;
  /** "Choose from Photos" (stage 4), when this login has Photos. */
  onGallery?: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <figure className="relative m-0">
      {photo.src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo.src} alt={photo.alt || label} className="block h-auto w-full" />
      ) : (
        <div className="flex w-full flex-col items-center justify-center gap-2 bg-[#efedf2] text-sm text-charcoal/60" style={{ aspectRatio: `${1 / ratio}` }}>
          <span aria-hidden="true" className="text-2xl">
            📷
          </span>
          <button
            type="button"
            className="btn-secondary px-3 py-1.5 text-sm"
            onClick={(e) => {
              e.stopPropagation();
              input.current?.click();
            }}
            data-add-photo
          >
            Add a photo
          </button>
          <span className="text-xs">From your computer or phone</span>
          {onGallery && (
            <button
              type="button"
              className="text-xs font-medium text-lilac-700 underline"
              onClick={(e) => {
                e.stopPropagation();
                onGallery();
              }}
              data-add-from-photos
            >
              or choose from Photos
            </button>
          )}
        </div>
      )}
      {photo.caption && <figcaption className="px-3 pt-1.5 text-center text-[13px] leading-snug text-[#6b7280]">{photo.caption}</figcaption>}
      {busy && <div className="absolute inset-0 flex items-center justify-center bg-white/70 text-sm font-medium text-charcoal">Uploading…</div>}
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="sr-only"
        aria-label={`Upload ${label}`}
        data-photo-input
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onPick(f);
        }}
      />
    </figure>
  );
}

// ---------------------------------------------------------------------------
// Photo settings: replace, crop, caption, description and who's in it
// ---------------------------------------------------------------------------

export function PhotoSettings({
  photo,
  label,
  busy,
  onPick,
  onChange,
  onCrop,
  noCaption = false,
  cropLabel = "Crop",
  onGallery,
  use = "newsletter",
}: {
  photo: Photo;
  label: string;
  busy: boolean;
  onPick: (file: File) => void;
  onChange: (next: Photo) => void;
  onCrop: () => void;
  noCaption?: boolean;
  cropLabel?: string;
  /** "Choose from Photos" (stage 4), when this login has Photos. */
  onGallery?: () => void;
  /** The permission this email's photos are checked against. */
  use?: DesignPhotoUse;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-3 text-sm" data-photo-settings={label}>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-secondary px-3 py-1.5" disabled={busy} onClick={() => input.current?.click()} data-replace-photo>
          {photo.src ? "Replace photo" : "Upload photo"}
        </button>
        {onGallery && (
          <button type="button" className="btn-secondary px-3 py-1.5" disabled={busy} onClick={onGallery} data-choose-from-photos>
            Choose from Photos
          </button>
        )}
        <button type="button" className="btn-secondary px-3 py-1.5" disabled={busy || !photo.src} onClick={onCrop} data-crop-photo>
          {cropLabel}
        </button>
        <input
          ref={input}
          type="file"
          accept="image/*"
          className="sr-only"
          aria-label={`Replace ${label}`}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) onPick(f);
          }}
        />
      </div>
      <div className={cn("grid gap-3", !noCaption && "sm:grid-cols-2")}>
        {!noCaption && (
          <label className="flex flex-col gap-1">
            <span className="font-medium text-charcoal">Caption</span>
            <input className="input" maxLength={300} value={photo.caption} onChange={(e) => onChange({ ...photo, caption: e.target.value })} placeholder="Shown under the photo (optional)" />
          </label>
        )}
        <label className="flex flex-col gap-1">
          <span className="font-medium text-charcoal">Image description</span>
          <input className="input" maxLength={300} value={photo.alt} onChange={(e) => onChange({ ...photo, alt: e.target.value })} placeholder="For screen readers, e.g. Tamariki planting seedlings" />
        </label>
      </div>
      {photo.src && photo.galleryId && (
        <p className="rounded-lg bg-lilac-50 px-3 py-2 text-xs text-charcoal/80" data-from-photos>
          From Photos. The children tagged there are checked again, with any added since, before this email can be sent.
        </p>
      )}
      {photo.src && <PeoplePicker people={photo.people} use={use} onChange={(people) => onChange({ ...photo, people })} />}
    </div>
  );
}

/** "Who's in this photo?" — Earlydesk can't recognise faces, so the sender
 * says. Tagged children are checked against newsletter photo permission. */
function PeoplePicker({ people, onChange, use = "newsletter" }: { people: PhotoPeople; onChange: (p: PhotoPeople) => void; use?: DesignPhotoUse }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Array<{ id: string; name: string; room: string | null }>>([]);
  const [perms, setPerms] = useState<PhotoChild[]>([]);
  const tagged = people.status === "tagged" ? people.childIds : [];
  const taggedKey = tagged.join(",");

  useEffect(() => {
    let live = true;
    if (!taggedKey) {
      setPerms([]);
      return;
    }
    photoPermissions(taggedKey.split(","), use).then((p) => live && setPerms(p));
    return () => {
      live = false;
    };
  }, [taggedKey, use]);
  const word = use === "notices" ? "centre notice" : "newsletter";

  useEffect(() => {
    let live = true;
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    const t = setTimeout(() => {
      searchChildrenForPhoto(q).then((r) => live && setResults(r));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query]);

  const name = useId();
  const radio = (value: "unknown" | "none", text: string) => (
    <label className="flex items-start gap-2">
      <input type="radio" name={name} value={value} className="mt-1 accent-charcoal" checked={people.status === value} onChange={() => onChange({ status: value })} />
      <span>{text}</span>
    </label>
  );

  return (
    <fieldset className="rounded-xl border border-charcoal/10 p-3" data-photo-people>
      <legend className="px-1 font-medium text-charcoal">Who&apos;s in this photo?</legend>
      <div className="flex flex-col gap-1.5">
        {radio("unknown", "Not checked yet (you'll be asked to check permission before sending)")}
        {radio("none", "No children, or no child can be identified")}
      </div>
      <div className="mt-2">
        <span className="block font-medium text-charcoal">Or add the children in it</span>
        <input className="input mt-1" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a child's name" aria-label="Search for a child in this photo" />
        {results.length > 0 && (
          <ul className="mt-1 max-h-40 overflow-y-auto rounded-lg border border-charcoal/10">
            {results
              .filter((r) => !tagged.includes(r.id))
              .map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className="w-full px-3 py-1.5 text-left hover:bg-lilac-50"
                    onClick={() => {
                      onChange({ status: "tagged", childIds: [...tagged, r.id] });
                      setQuery("");
                      setResults([]);
                    }}
                  >
                    {r.name}
                    {r.room ? <span className="text-charcoal/60"> · {r.room}</span> : null}
                  </button>
                </li>
              ))}
          </ul>
        )}
        {tagged.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1.5" data-tagged-children>
            {tagged.map((id) => {
              const p = perms.find((x) => x.id === id);
              return (
                <li key={id} className={cn("flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium", p ? (p.newsletter ? "bg-status-readyBg text-status-ready" : "bg-status-actionBg text-status-action") : "bg-sand-100 text-charcoal")}>
                  <span>
                    {p?.name ?? "Checking…"}
                    {p ? (p.newsletter ? ` · ${word} OK` : ` · no ${word} permission`) : ""}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${p?.name ?? "child"}`}
                    className="text-charcoal/50 hover:text-charcoal"
                    onClick={() => {
                      const rest = tagged.filter((x) => x !== id);
                      onChange(rest.length ? { status: "tagged", childIds: rest } : { status: "unknown" });
                    }}
                  >
                    ✕
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {perms.some((p) => !p.newsletter) && (
          <p role="alert" className="mt-2 rounded-lg bg-status-actionBg px-3 py-2 text-xs text-charcoal">
            A child in this photo doesn&apos;t have permission for images in {use === "notices" ? "centre notices" : "whānau newsletters"}. Replace the photo before sending. You can still send yourself a test.
          </p>
        )}
      </div>
    </fieldset>
  );
}

// ---------------------------------------------------------------------------
// Crop
// ---------------------------------------------------------------------------

const ASPECTS = [
  { key: "original", label: "Original" },
  { key: "landscape", label: "Landscape 3:2", value: 3 / 2 },
  { key: "wide", label: "Wide 16:9", value: 16 / 9 },
  { key: "square", label: "Square", value: 1 },
  { key: "portrait", label: "Portrait 4:5", value: 4 / 5 },
] as const;

/** Crop by choosing a shape, zooming and dragging the photo into place. The
 * crop is saved as a new photo; the original file is left untouched. */
export function CropDialog({ src, onClose, onCropped, fixedAspect = null }: { src: string; onClose: () => void; onCropped: (p: Pick<Photo, "src" | "path" | "width" | "height">) => void; /** Width/height the crop must keep (Three photos). */ fixedAspect?: number | null }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aspectKey, setAspectKey] = useState<(typeof ASPECTS)[number]["key"]>("landscape");
  const [zoom, setZoom] = useState(1);
  // null = centred (until the photo is dragged).
  const [offset, setOffset] = useState<{ x: number; y: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const [W] = useState(() => Math.min(fixedAspect && fixedAspect < 1 ? 340 : 480, typeof window === "undefined" ? 480 : Math.max(240, window.innerWidth - 72)));

  useEffect(() => {
    loadImage(src).then(setImg, (e) => setError(e.message));
  }, [src]);

  const aspect = fixedAspect ?? (img ? (aspectKey === "original" ? img.naturalWidth / img.naturalHeight : ((ASPECTS.find((a) => a.key === aspectKey) as { value?: number } | undefined)?.value ?? 1.5)) : 1.5);
  const H = Math.round(W / (aspect as number));
  const base = img ? Math.max(W / img.naturalWidth, H / img.naturalHeight) : 1;
  const s = base * zoom;
  const dw = img ? img.naturalWidth * s : W;
  const dh = img ? img.naturalHeight * s : H;
  const clamp = (o: { x: number; y: number }) => ({ x: Math.min(0, Math.max(W - dw, o.x)), y: Math.min(0, Math.max(H - dh, o.y)) });
  const pos = clamp(offset ?? { x: (W - dw) / 2, y: (H - dh) / 2 });

  async function save() {
    if (!img) return;
    setSaving(true);
    setError(null);
    try {
      const out = await toJpeg(img, -pos.x / s, -pos.y / s, W / s, H / s);
      const fd = new FormData();
      fd.append("file", new File([out.blob], "cropped.jpg", { type: "image/jpeg" }));
      const res = await uploadEmailImage(fd);
      if (!res.success) throw new Error(res.error);
      onCropped({ src: res.src, path: res.path, width: out.width, height: out.height });
    } catch (e) {
      setError(e instanceof Error && /tainted|insecure/i.test(e.message) ? "This photo can't be cropped here. Replace it with the cropped version instead." : e instanceof Error ? e.message : "Couldn't crop the photo.");
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={() => (saving ? undefined : onClose())} title={fixedAspect ? "Reposition photo" : "Crop photo"} size="lg">
      <div className="flex flex-col gap-4 text-sm" data-crop-dialog>
        <div className={cn("flex flex-wrap gap-1.5", fixedAspect ? "hidden" : "")}>
          {ASPECTS.map((a) => (
            <button
              key={a.key}
              type="button"
              className={cn("rounded-full border px-3 py-1 text-xs font-medium", aspectKey === a.key ? "border-charcoal bg-charcoal text-white" : "border-charcoal/20 text-charcoal hover:border-charcoal/40")}
              onClick={() => {
                setAspectKey(a.key);
                setOffset(null);
              }}
            >
              {a.label}
            </button>
          ))}
        </div>
        <div className="mx-auto max-w-full overflow-hidden rounded-lg bg-charcoal/10" style={{ width: W, height: H, touchAction: "none", cursor: "grab" }}
          onPointerDown={(e) => {
            (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, ox: pos.x, oy: pos.y };
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            setOffset(clamp({ x: drag.current.ox + e.clientX - drag.current.x, y: drag.current.oy + e.clientY - drag.current.y }));
          }}
          onPointerUp={() => {
            if (drag.current) setOffset(pos);
            drag.current = null;
          }}
        >
          {img ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt="" draggable={false} style={{ width: dw, height: dh, maxWidth: "none", transform: `translate(${pos.x}px, ${pos.y}px)` }} />
          ) : (
            <div className="flex h-full items-center justify-center text-charcoal/60">{error ?? "Loading…"}</div>
          )}
        </div>
        <label className="flex items-center gap-3">
          <span className="font-medium text-charcoal">Zoom</span>
          <input type="range" min={1} max={3} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="flex-1 accent-charcoal" aria-label="Zoom" />
        </label>
        <p className="text-xs text-charcoal/60">Drag the photo to choose what shows. The crop is saved as a new copy; the original isn&apos;t changed.</p>
        {error && img && (
          <p role="alert" className="rounded-xl border border-status-action/40 bg-status-actionBg px-3 py-2">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary" disabled={saving || !img} onClick={() => void save()} data-save-crop>
            {saving ? "Saving…" : "Use cropped photo"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
