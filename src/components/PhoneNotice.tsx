import { Smartphone } from 'lucide-react';

/**
 * Said to someone who opens ShelfVis on a phone (usePhone.ts): it will work, badly. It is part of
 * the page, above everything else, so it covers nothing; "Continue anyway" puts it away for good.
 */
export function PhoneNotice({ onDismiss }: { onDismiss: () => void }) {
  return (
    <aside className="phone-notice" role="note" aria-label="ShelfVis on a phone">
      <Smartphone size={18} aria-hidden />
      <p>
        <b>ShelfVis is made for a laptop or desktop screen.</b> On a phone, dragging bins and the shelf view are hard to use.
        Anything you save here stays in this phone’s browser: it will not be on your computer.
      </p>
      <button className="btn btn-sm" onClick={onDismiss}>Continue anyway</button>
    </aside>
  );
}
