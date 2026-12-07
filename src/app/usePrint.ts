import { useEffect, useState } from 'react';
import type { VisualScope } from '../render/download';

/**
 * Printing: `print(scope)` puts the print sheets on the page (the caller renders
 * them while `printScope` is set), opens the browser's print dialog once they
 * have rendered, and takes them away again when the dialog closes.
 */
export function usePrint() {
  const [printScope, setPrintScope] = useState<VisualScope | null>(null);

  useEffect(() => {
    if (!printScope) return;
    const done = () => setPrintScope(null);
    window.addEventListener('afterprint', done);
    const t = setTimeout(() => window.print(), 150);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', done);
    };
  }, [printScope]);

  return { printScope, print: setPrintScope };
}
