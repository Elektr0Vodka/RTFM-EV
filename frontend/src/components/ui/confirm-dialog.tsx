import * as React from 'react';

import { useT } from '../../i18n';
import { Button } from './button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './dialog';

export interface ConfirmOptions {
  /** Defaults to "Are you sure?". */
  title?: React.ReactNode;
  /** The question. Line breaks in a string are kept. */
  description: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button, and focus starts on Cancel. */
  destructive?: boolean;
  /**
   * For a question that must be answered on purpose: focus starts on Cancel, and a key that
   * is still held from opening it presses nothing.
   */
  careful?: boolean;
}

interface ConfirmDialogProps extends ConfirmOptions {
  open: boolean;
  onConfirm: () => void;
  /** Cancel button, Escape and a click on the backdrop. */
  onCancel: () => void;
  /** Portal target, see `DialogContent`. */
  container?: HTMLElement | null;
}

/**
 * The app's confirm box. Most callers want `useConfirm()`; use this directly
 * only where the open state already lives in the component.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive = false,
  careful = false,
  onConfirm,
  onCancel,
  container,
}: ConfirmDialogProps) {
  const t = useT();
  const cancelRef = React.useRef<HTMLButtonElement>(null);
  const confirmRef = React.useRef<HTMLButtonElement>(null);
  // Radix only returns focus to a <DialogTrigger>, and there is none here.
  const returnFocusRef = React.useRef<Element | null>(null);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent
        role="alertdialog"
        size="sm"
        container={container}
        hideCloseButton
        onKeyDownCapture={(event) => {
          if (careful && event.repeat && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
          }
        }}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          returnFocusRef.current = document.activeElement;
          (destructive || careful ? cancelRef : confirmRef).current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const target = returnFocusRef.current;
          if (target instanceof HTMLElement && target.isConnected) target.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title ?? t('confirm_dialog_title')}</DialogTitle>
          <DialogDescription asChild>
            <div className="whitespace-pre-line break-words">{description}</div>
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button ref={cancelRef} type="button" variant="outline" onClick={onCancel}>
            {cancelLabel ?? t('common_cancel')}
          </Button>
          <Button
            ref={confirmRef}
            type="button"
            variant={destructive ? 'destructive' : 'default'}
            onClick={onConfirm}
          >
            {confirmLabel ?? t('common_confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const missingProvider: ConfirmFn = () => {
  const error = new Error('useConfirm() was called without a <ConfirmProvider> above it');
  console.error(error);
  return Promise.reject(error);
};

const ConfirmContext = React.createContext<ConfirmFn>(missingProvider);

/**
 * Ask the user and wait for the answer:
 * `if (!(await confirm({ description: t('...'), destructive: true }))) return;`
 */
export function useConfirm(): ConfirmFn {
  return React.useContext(ConfirmContext);
}

interface Request {
  open: boolean;
  options: ConfirmOptions;
  container: HTMLElement | null;
}

/** Renders the one dialog behind `useConfirm()`. Mount once per React root. */
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [request, setRequest] = React.useState<Request | null>(null);
  const resolveRef = React.useRef<((ok: boolean) => void) | null>(null);

  const confirm = React.useCallback<ConfirmFn>((options) => {
    // One question at a time: a second one (a double click, a key repeat) is
    // answered "no", so its action cannot run a second time.
    if (resolveRef.current) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      resolveRef.current = resolve;
      // In fullscreen only the fullscreen element's subtree is visible.
      const fullscreen = document.fullscreenElement;
      setRequest({
        open: true,
        options,
        container: fullscreen instanceof HTMLElement ? fullscreen : null,
      });
    });
  }, []);

  const answer = (ok: boolean) => {
    const resolve = resolveRef.current;
    if (!resolve) return;
    resolveRef.current = null;
    // The options stay so the text is still there while the dialog fades out.
    setRequest((current) => current && { ...current, open: false });
    resolve(ok);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {request && (
        <ConfirmDialog
          {...request.options}
          open={request.open}
          container={request.container}
          onConfirm={() => answer(true)}
          onCancel={() => answer(false)}
        />
      )}
    </ConfirmContext.Provider>
  );
}
