// PDF.js, the renderer the policy reader uses to draw a PDF on the page.
//
// It is kept as plain files in public/vendor/pdfjs (see the README there),
// not in the app's own code, and is fetched only when someone opens a policy
// document: no other page downloads it. Nothing is sent to another site; the
// file is drawn in the person's own browser.

export type PdfJs = any;
export type PdfDocument = any;
export type PdfPageProxy = any;

const BASE = "/vendor/pdfjs";

let loading: Promise<PdfJs> | null = null;

export function loadPdfJs(): Promise<PdfJs> {
  if (!loading) {
    const url = `${BASE}/pdf.min.mjs`;
    loading = (import(/* webpackIgnore: true */ url) as Promise<PdfJs>)
      .then((mod) => {
        mod.GlobalWorkerOptions.workerSrc = `${BASE}/pdf.worker.min.mjs`;
        return mod;
      })
      .catch((e) => {
        loading = null; // a failed download can be retried
        throw e;
      });
  }
  return loading;
}

export const STANDARD_FONTS_URL = `${BASE}/standard_fonts/`;
