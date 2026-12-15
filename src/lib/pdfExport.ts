import html2pdf from 'html2pdf.js';

export interface ExportElementToPdfOptions {
  elementId: string;
  filename: string;
  orientation?: 'landscape' | 'portrait';
}

const UNSUPPORTED_COLOR_REGEX = /(oklch|oklab|color-mix|\blab\(|\blch\(|\bcolor\()/i;

const COLOR_PROPERTIES: ReadonlyArray<{ js: keyof CSSStyleDeclaration; css: string }> = [
  { js: 'color', css: 'color' },
  { js: 'backgroundColor', css: 'background-color' },
  { js: 'borderTopColor', css: 'border-top-color' },
  { js: 'borderRightColor', css: 'border-right-color' },
  { js: 'borderBottomColor', css: 'border-bottom-color' },
  { js: 'borderLeftColor', css: 'border-left-color' },
  { js: 'outlineColor', css: 'outline-color' },
  { js: 'textDecorationColor', css: 'text-decoration-color' },
  { js: 'columnRuleColor', css: 'column-rule-color' },
  { js: 'caretColor', css: 'caret-color' },
  { js: 'fill', css: 'fill' },
  { js: 'stroke', css: 'stroke' },
];

let cachedColorCtx: CanvasRenderingContext2D | null = null;
const colorConversionCache = new Map<string, string>();

function getColorConverterContext(): CanvasRenderingContext2D | null {
  if (!cachedColorCtx && typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    cachedColorCtx = canvas.getContext('2d', { willReadFrequently: true });
  }
  return cachedColorCtx;
}

function resolveCssColorToRgba(cssColor: string): string {
  if (!cssColor || cssColor === 'none' || cssColor === 'transparent') {
    return cssColor;
  }
  if (!UNSUPPORTED_COLOR_REGEX.test(cssColor)) {
    return cssColor;
  }
  const cached = colorConversionCache.get(cssColor);
  if (cached) return cached;

  const ctx = getColorConverterContext();
  if (!ctx) return '#0f172a';

  try {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = 'rgba(0, 0, 0, 0)';
    ctx.fillStyle = cssColor;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    const resolved =
      a === 0
        ? 'rgba(0, 0, 0, 0)'
        : a === 255
          ? `rgb(${r}, ${g}, ${b})`
          : `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`;
    colorConversionCache.set(cssColor, resolved);
    return resolved;
  } catch {
    return '#0f172a';
  }
}

function sanitizeClonedDocumentForHtml2Canvas(clonedDoc: Document, clonedEl: HTMLElement): void {
  const docEl = clonedDoc.documentElement;
  const bodyEl = clonedDoc.body;

  if (docEl) {
    docEl.style.setProperty('background', '#ffffff', 'important');
    docEl.style.setProperty('background-color', '#ffffff', 'important');
    docEl.style.setProperty('color', '#0f172a', 'important');
  }
  if (bodyEl) {
    bodyEl.style.setProperty('background', '#ffffff', 'important');
    bodyEl.style.setProperty('background-color', '#ffffff', 'important');
    bodyEl.style.setProperty('color', '#0f172a', 'important');
    bodyEl.style.setProperty('margin', '0', 'important');
    bodyEl.style.setProperty('padding', '0', 'important');
  }

  const safetyStyle = clonedDoc.createElement('style');
  safetyStyle.textContent = `
    html, body {
      background: #ffffff !important;
      background-color: #ffffff !important;
      color: #0f172a !important;
    }
    *, *::before, *::after {
      background-image: none !important;
      box-shadow: none !important;
      text-shadow: none !important;
      list-style-image: none !important;
      --tw-shadow: 0 0 #0000 !important;
      --tw-ring-shadow: 0 0 #0000 !important;
      --tw-inset-shadow: 0 0 #0000 !important;
      --tw-inset-ring-shadow: 0 0 #0000 !important;
      --tw-drop-shadow: none !important;
    }
    *::before, *::after {
      content: none !important;
    }
    .html2pdf__overlay,
    .html2pdf__container {
      opacity: 1 !important;
      background: #ffffff !important;
      background-color: #ffffff !important;
    }
  `;
  clonedDoc.head?.appendChild(safetyStyle);

  const view = clonedDoc.defaultView;
  if (!view) return;

  const nodes: Element[] = [];
  if (docEl) nodes.push(docEl);
  if (bodyEl) nodes.push(bodyEl);
  nodes.push(clonedEl);
  clonedEl.querySelectorAll('*').forEach((node) => nodes.push(node));

  for (const node of nodes) {
    const htmlNode = node as HTMLElement;
    const cs = view.getComputedStyle(node);

    for (const prop of COLOR_PROPERTIES) {
      const val = cs[prop.js] as string | undefined;
      if (val && UNSUPPORTED_COLOR_REGEX.test(val)) {
        htmlNode.style?.setProperty?.(prop.css, resolveCssColorToRgba(val), 'important');
      }
    }
  }
}

function buildPreparedPdfSandbox(original: HTMLElement): HTMLElement {
  const sandbox = document.createElement('div');
  sandbox.className = 'exporting-pdf-sandbox';
  sandbox.setAttribute('dir', 'rtl');

  const clone = original.cloneNode(true) as HTMLElement;

  // Strip interactive controls and screen-only UI from the cloned subtree
  clone
    .querySelectorAll('.no-print, .no-pdf, .print\\:hidden, .print-dot-hide, button, select, input')
    .forEach((el) => el.remove());

  // Reveal print-only containers & sections (including root clone itself if hidden print:block)
  const allNodes: HTMLElement[] = [clone, ...Array.from(clone.querySelectorAll<HTMLElement>('*'))];
  for (const el of allNodes) {
    if (
      el.classList.contains('hidden') &&
      (el.classList.contains('print:block') ||
        el.classList.contains('print:table-header-group') ||
        el.classList.contains('print:table-footer-group') ||
        el.classList.contains('printable-report-sheet'))
    ) {
      el.classList.remove('hidden');
    }
  }

  // Unwrap PrintReportLayout outer wrapper table into ordered block divs (header -> body -> footer)
  // so html2canvas renders full A4 width cleanly without outer-table layout quirks.
  clone.querySelectorAll<HTMLTableElement>('table.print-layout-table').forEach((layoutTable) => {
    const wrapper = document.createElement('div');
    wrapper.className = 'w-full space-y-1.5';
    wrapper.setAttribute('dir', 'rtl');

    const theadCell = layoutTable.querySelector(':scope > thead.print-layout-thead .print-layout-header-cell');
    const tbodyCells = layoutTable.querySelectorAll(':scope > tbody.print-layout-tbody .print-layout-cell');
    const tfootCell = layoutTable.querySelector(':scope > tfoot.print-layout-tfoot .print-layout-footer-cell');

    if (theadCell) {
      const headerBox = document.createElement('div');
      headerBox.className = 'w-full mb-1';
      while (theadCell.firstChild) headerBox.appendChild(theadCell.firstChild);
      wrapper.appendChild(headerBox);
    }

    tbodyCells.forEach((cell) => {
      const bodyBox = document.createElement('div');
      bodyBox.className = 'w-full';
      while (cell.firstChild) bodyBox.appendChild(cell.firstChild);
      wrapper.appendChild(bodyBox);
    });

    if (tfootCell) {
      const footerBox = document.createElement('div');
      footerBox.className = 'w-full mt-2 pt-1';
      while (tfootCell.firstChild) footerBox.appendChild(tfootCell.firstChild);
      wrapper.appendChild(footerBox);
    }

    layoutTable.replaceWith(wrapper);
  });

  sandbox.appendChild(clone);
  return sandbox;
}

export async function exportElementToPdf({
  elementId,
  filename,
  orientation = 'landscape',
}: ExportElementToPdfOptions): Promise<void> {
  const original = document.getElementById(elementId);
  if (!original) {
    throw new Error(`Report element #${elementId} was not found`);
  }

  try {
    if (document.fonts?.ready) {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 600)),
      ]);
    }
  } catch {
    // Ignore font readiness failures and continue export
  }

  const sandbox = buildPreparedPdfSandbox(original);

  const opt = {
    margin: [0.18, 0.22, 0.18, 0.22] as [number, number, number, number],
    filename,
    image: { type: 'jpeg' as const, quality: 0.98 },
    pagebreak: {
      mode: ['css', 'legacy'] as Array<'avoid-all' | 'css' | 'legacy'>,
      avoid: ['.avoid-break'],
    },
    html2canvas: {
      scale: 2,
      useCORS: true,
      allowTaint: false,
      imageTimeout: 5000,
      backgroundColor: '#ffffff',
      logging: false,
      scrollX: 0,
      scrollY: 0,
      onclone: (clonedDoc: Document, clonedEl: HTMLElement) => {
        sanitizeClonedDocumentForHtml2Canvas(clonedDoc, clonedEl);
      },
    },
    jsPDF: {
      unit: 'in' as const,
      format: 'a4' as const,
      orientation,
    },
  };

  try {
    await html2pdf().set(opt).from(sandbox).save();
  } finally {
    document.querySelectorAll('.html2pdf__overlay').forEach((el) => el.remove());
  }
}
