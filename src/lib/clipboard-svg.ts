/**
 * Clipboard helpers for converted pages.
 *
 * Note: Most design tools (including Canva) do NOT accept image/svg+xml
 * from the clipboard. Uploading a downloaded .svg file is the reliable path.
 * We only offer PNG (widely pasteable) and plain-text markup (for code).
 */

export async function svgStringToPngBlob(
  svg: string,
  scale = 2
): Promise<Blob> {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svg, "image/svg+xml");
  const root = doc.documentElement;
  if (!root.getAttribute("xmlns")) {
    root.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  }

  let w = parseFloat(root.getAttribute("width") || "");
  let h = parseFloat(root.getAttribute("height") || "");
  const vb = root.getAttribute("viewBox");
  if ((!w || !h) && vb) {
    const parts = vb.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4) {
      w = parts[2];
      h = parts[3];
    }
  }
  if (!w || !h || Number.isNaN(w) || Number.isNaN(h)) {
    w = 595;
    h = 842;
  }

  const serialized = new XMLSerializer().serializeToString(root);
  const blob = new Blob([serialized], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);

  try {
    const img = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("PNG encode failed"))),
        "image/png"
      );
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to rasterize SVG"));
    img.src = src;
  });
}

/** Copy as PNG — works in many paste targets (not a substitute for .svg upload). */
export async function copySvgAsPng(svg: string): Promise<void> {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
    throw new Error("Clipboard images not supported in this browser");
  }
  const png = await svgStringToPngBlob(svg);
  await navigator.clipboard.write([
    new ClipboardItem({ "image/png": png }),
  ]);
}

/** Plain-text SVG source (for editors / code). */
export async function copySvgMarkup(svg: string): Promise<void> {
  await navigator.clipboard.writeText(svg);
}
