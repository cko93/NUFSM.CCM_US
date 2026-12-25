// Confirmation dialogs, split from the initial logbook bundle and fetched right after hydration
// so they are ready (including offline) before anyone asks to delete or sign out.
import { AlertDialog } from '@astryxdesign/core/AlertDialog';

export interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  description: string;
  actionLabel: string;
  cancelLabel: string;
  isDestructive: boolean;
  onAction: () => void;
  onCancel: () => void;
}

export default function ConfirmDialog(props: ConfirmDialogProps) {
  return (
    <AlertDialog
      isOpen={props.isOpen}
      onOpenChange={(open) => { if (!open) props.onCancel(); }}
      title={props.title}
      description={props.description}
      actionLabel={props.actionLabel}
      actionVariant={props.isDestructive ? 'destructive' : 'primary'}
      cancelLabel={props.cancelLabel}
      onAction={props.onAction}
    />
  );
}
