import type { PageText, ParsedDocument } from './types';

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const ACCEPTED_EXTENSIONS = ['.pdf', '.txt', '.md', '.markdown', '.csv', '.json', '.html', '.htm'];

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot).toLowerCase();
}

export function isSupported(file: File): boolean {
  return ACCEPTED_EXTENSIONS.includes(extensionOf(file.name));
}

/** Strips tags, scripts and styles from HTML, keeping block boundaries as line breaks. */
export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, noscript').forEach((el) => el.remove());
  doc.querySelectorAll('p, div, br, li, h1, h2, h3, h4, h5, h6, tr, section, article').forEach((el) => {
    el.append('\n');
  });
  return doc.body?.textContent ?? '';
}

async function parsePdf(file: File): Promise<PageText[]> {
  // Loaded on demand so the PDF engine is not part of the initial bundle.
  const pdfjs = await import('pdfjs-dist');
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const pdf = await task.promise;
  const pages: PageText[] = [];
  try {
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      let text = '';
      for (const item of content.items) {
        if (!('str' in item)) continue;
        text += item.str + (item.hasEOL ? '\n' : ' ');
      }
      pages.push({ page: n, text });
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
  return pages;
}

/** Extracts text from a supported file, entirely in the browser. */
export async function parseFile(file: File): Promise<ParsedDocument> {
  if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name} is larger than 20 MB.`);
  const ext = extensionOf(file.name);
  let pages: PageText[];
  if (ext === '.pdf') pages = await parsePdf(file);
  else if (ext === '.html' || ext === '.htm') pages = [{ page: null, text: htmlToText(await file.text()) }];
  else if (ACCEPTED_EXTENSIONS.includes(ext)) pages = [{ page: null, text: await file.text() }];
  else throw new Error(`${file.name}: unsupported file type. Use ${ACCEPTED_EXTENSIONS.join(', ')}.`);

  if (!pages.some((p) => p.text.trim())) {
    throw new Error(`${file.name}: no text found. Scanned PDFs need OCR first.`);
  }
  return { name: file.name, pages };
}
