import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { layoutName } from '../model/defaults';
import { errorColumnIds, validateLayout } from '../model/rules';
import type { SizedLayout } from '../model/types';
import { unitWord } from '../model/units';
import { computeGeometry } from './geometry';
import { RackDrawing } from './RackDrawing';

import type { VisualScope } from './download';

/** Standalone SVG markup of the chosen units at `scale` px per inch. Problems are outlined in red, as on screen. */
export function buildSVG(layout: SizedLayout, scope: VisualScope, scale: number): { svg: string; width: number; height: number } {
  const geo = computeGeometry(layout, scope.unitIds, scope.holding);
  const title = `${layoutName(layout)} — ${new Date().toLocaleDateString()} — sizes in ${unitWord()}`;
  const errorIds = errorColumnIds(validateLayout(layout));
  const markup = renderToStaticMarkup(createElement(RackDrawing, { layout, geo, scale, title, errorIds }));
  const titleH = 4;
  return {
    svg: '<?xml version="1.0" encoding="UTF-8"?>\n' + markup,
    width: Math.round(geo.width * scale),
    height: Math.round((geo.height + titleH) * scale),
  };
}

/** Rasterise an SVG to PNG. Caps the size to stay within browser canvas limits. */
export async function svgToPng(layout: SizedLayout, scope: VisualScope, pxPerInch = 24): Promise<Blob> {
  const probe = computeGeometry(layout, scope.unitIds, scope.holding);
  const maxSide = 14000;
  const scale = Math.min(pxPerInch, maxSide / probe.width, maxSide / (probe.height + 4));
  const { svg, width, height } = buildSVG(layout, scope, scale);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    img.decoding = 'sync';
    await new Promise<void>((resolve, reject) => {
      img.addEventListener('load', () => resolve(), { once: true });
      img.addEventListener('error', () => reject(new Error('Could not render the drawing.')), { once: true });
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available in this browser.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed (image too large?).'))), 'image/png'),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
