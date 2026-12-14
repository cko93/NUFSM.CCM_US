import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { useState } from 'react';
import { createPortal } from 'react-dom';

export default function DialogDemo() {
  const [isOpen, setOpen] = useState(false);
  const [portalTarget, setPortalTarget] = useState<HTMLElement>();

  const dialog = (
    <Dialog isOpen={isOpen} onOpenChange={setOpen} aria-label="Theme preview">
      <DialogHeader title="Theme preview" onOpenChange={setOpen} />
      <label className="theme-picker">
        Theme
        <select
          data-theme-picker=""
          defaultValue={portalTarget?.ownerDocument.documentElement.dataset.themePreference ?? 'system'}
        >
          <option value="system">System</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </label>
    </Dialog>
  );

  return (
    <div>
      <Button
        label="Open theme dialog"
        variant="primary"
        onClick={(event) => {
          setPortalTarget(event.currentTarget.ownerDocument.body);
          setOpen(true);
        }}
      />
      {portalTarget ? createPortal(dialog, portalTarget) : dialog}
    </div>
  );
}
