export type PhotoPanel = { canvas: HTMLCanvasElement; label?: string; value?: string };
export type PhotoCaption = { title: string; detail: string };

declare global {
  interface Window {
    hawking?: { savePhoto: (bytes: Uint8Array, suggestedName: string) => Promise<{ saved: boolean; path?: string }> };
  }
}

/** Lays one or two rendered views side by side and adds the comparison labels and an optional caption. */
export function composePhoto(panels: PhotoPanel[], caption?: PhotoCaption) {
  const height = Math.max(...panels.map(panel => panel.canvas.height));
  const widths = panels.map(panel => Math.round(panel.canvas.width * height / panel.canvas.height));
  const output = document.createElement('canvas');
  output.width = widths.reduce((sum, width) => sum + width, 0);
  output.height = height;
  const context = output.getContext('2d')!;
  const unit = height / 1000;
  let x = 0;
  panels.forEach((panel, index) => {
    context.drawImage(panel.canvas, x, 0, widths[index], height);
    if (index > 0) {
      context.fillStyle = 'rgba(213, 230, 201, 0.4)';
      context.fillRect(x, 0, Math.max(1, unit * 1.5), height);
    }
    if (panel.label) {
      context.font = `500 ${Math.round(15 * unit)}px "DM Sans", sans-serif`;
      const text = `${panel.label}   ${panel.value ?? ''}`.trim();
      const padding = 16 * unit, boxWidth = context.measureText(text).width + padding * 2, boxHeight = 40 * unit;
      const left = x + (widths[index] - boxWidth) / 2, top = 40 * unit;
      context.fillStyle = 'rgba(12, 37, 42, 0.72)';
      context.fillRect(left, top, boxWidth, boxHeight);
      context.fillStyle = '#e1eed6';
      context.textBaseline = 'middle';
      context.fillText(text, left + padding, top + boxHeight / 2);
    }
    x += widths[index];
  });
  if (caption) {
    const gradient = context.createLinearGradient(0, height * 0.72, 0, height);
    gradient.addColorStop(0, 'rgba(7, 17, 23, 0)');
    gradient.addColorStop(1, 'rgba(7, 17, 23, 0.78)');
    context.fillStyle = gradient;
    context.fillRect(0, height * 0.72, output.width, height * 0.28);
    context.textBaseline = 'alphabetic';
    context.fillStyle = '#eef4ed';
    context.font = `${Math.round(52 * unit)}px "Libre Caslon Display", Georgia, serif`;
    context.fillText(caption.title, 48 * unit, height - 86 * unit);
    context.fillStyle = '#c8deb2';
    context.font = `500 ${Math.round(15 * unit)}px "DM Sans", sans-serif`;
    context.fillText(caption.detail.toUpperCase(), 50 * unit, height - 48 * unit);
    context.fillStyle = 'rgba(200, 222, 178, 0.75)';
    context.textAlign = 'right';
    context.fillText("THE WORLD THROUGH HAWKING'S EYES", output.width - 48 * unit, height - 48 * unit);
    context.textAlign = 'left';
  }
  return output;
}

export function photoName(landmarkId: string, date = new Date()) {
  const stamp = date.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
  return `${landmarkId}-${stamp}.png`;
}

/** Saves through the desktop shell's save dialog, or downloads the file when running in a plain browser. */
export async function savePhoto(canvas: HTMLCanvasElement, name: string) {
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(value => value ? resolve(value) : reject(new Error('The photo could not be encoded.')), 'image/png'));
  if (window.hawking?.savePhoto) return window.hawking.savePhoto(new Uint8Array(await blob.arrayBuffer()), name);
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return { saved: true };
}
