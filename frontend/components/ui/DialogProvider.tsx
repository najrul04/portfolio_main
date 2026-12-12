'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AiOutlineDelete, AiOutlineExclamationCircle, AiOutlineInfoCircle } from 'react-icons/ai';

// Themed replacement for window.confirm / window.alert. WHY: the browser's
// popups ignore the site's look and can't be styled. Usage:
//   const { confirm, notify } = useDialog();
//   if (!(await confirm({ title: 'Delete this post?', tone: 'danger' }))) return;
//   await notify({ title: "Couldn't save", message: err.message, tone: 'error' });

type Tone = 'danger' | 'error' | 'info';

export interface ConfirmOptions {
   title: string;
   message?: ReactNode;
   confirmLabel?: string; // default "Delete" for danger, else "OK"
   cancelLabel?: string;
   tone?: Tone;
}

export interface NotifyOptions {
   title: string;
   message?: ReactNode;
   tone?: Tone;
   okLabel?: string;
}

interface DialogApi {
   confirm: (options: ConfirmOptions) => Promise<boolean>;
   notify: (options: NotifyOptions) => Promise<void>;
}

interface OpenDialog {
   kind: 'confirm' | 'notify';
   title: string;
   message?: ReactNode;
   tone: Tone;
   confirmLabel: string;
   cancelLabel: string;
   resolve: (ok: boolean) => void;
}

const DialogContext = createContext<DialogApi | null>(null);

export const useDialog = (): DialogApi => {
   const ctx = useContext(DialogContext);
   if (!ctx) throw new Error('useDialog must be used inside <DialogProvider>');
   return ctx;
};

const TONE_ICON = {
   danger: AiOutlineDelete,
   error: AiOutlineExclamationCircle,
   info: AiOutlineInfoCircle,
} as const;

export const DialogProvider = ({ children }: { children: ReactNode }) => {
   const [dialog, setDialog] = useState<OpenDialog | null>(null);
   const [mounted, setMounted] = useState(false);
   const cancelRef = useRef<HTMLButtonElement>(null);
   const confirmRef = useRef<HTMLButtonElement>(null);
   // Element focused before opening, so focus goes back there afterwards.
   const returnFocus = useRef<HTMLElement | null>(null);

   useEffect(() => setMounted(true), []);

   const open = useCallback((next: Omit<OpenDialog, 'resolve'>) => {
      returnFocus.current = document.activeElement as HTMLElement | null;
      return new Promise<boolean>((resolve) => {
         setDialog((prev) => {
            prev?.resolve(false); // a second popup cancels the first
            return { ...next, resolve };
         });
      });
   }, []);

   const close = useCallback((ok: boolean) => {
      setDialog((current) => {
         current?.resolve(ok);
         return null;
      });
      returnFocus.current?.focus?.();
   }, []);

   const api: DialogApi = {
      confirm: useCallback(
         (o: ConfirmOptions) =>
            open({
               kind: 'confirm',
               title: o.title,
               message: o.message,
               tone: o.tone ?? 'danger',
               confirmLabel: o.confirmLabel ?? ((o.tone ?? 'danger') === 'danger' ? 'Delete' : 'OK'),
               cancelLabel: o.cancelLabel ?? 'Cancel',
            }),
         [open],
      ),
      notify: useCallback(
         async (o: NotifyOptions) => {
            await open({
               kind: 'notify',
               title: o.title,
               message: o.message,
               tone: o.tone ?? 'error',
               confirmLabel: o.okLabel ?? 'OK',
               cancelLabel: '',
            });
         },
         [open],
      ),
   };

   // Focus the safe choice (Cancel) for destructive dialogs, so a stray Enter
   // never deletes anything; Escape always cancels.
   useEffect(() => {
      if (!dialog) return;
      (dialog.kind === 'confirm' ? cancelRef : confirmRef).current?.focus();
      const onKey = (e: KeyboardEvent) => {
         if (e.key === 'Escape') {
            e.preventDefault();
            close(false);
         }
         // Keep Tab inside the dialog (only two buttons).
         if (e.key === 'Tab') {
            const buttons = [cancelRef.current, confirmRef.current].filter(Boolean) as HTMLElement[];
            const i = buttons.indexOf(document.activeElement as HTMLElement);
            e.preventDefault();
            buttons[(i + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
         }
      };
      document.addEventListener('keydown', onKey);
      return () => document.removeEventListener('keydown', onKey);
   }, [dialog, close]);

   const Icon = dialog ? TONE_ICON[dialog.tone] : null;

   return (
      <DialogContext.Provider value={api}>
         {children}
         {mounted &&
            dialog &&
            Icon &&
            createPortal(
               <div className="app_dialog_backdrop" onMouseDown={(e) => e.target === e.currentTarget && close(false)}>
                  <div
                     className={`app_dialog app_dialog--${dialog.tone}`}
                     role="alertdialog"
                     aria-modal="true"
                     aria-labelledby="app_dialog_title"
                     aria-describedby={dialog.message ? 'app_dialog_message' : undefined}
                  >
                     <span className="app_dialog_icon" aria-hidden>
                        <Icon />
                     </span>
                     <h4 id="app_dialog_title" className="app_dialog_title">
                        {dialog.title}
                     </h4>
                     {dialog.message && (
                        <p id="app_dialog_message" className="app_dialog_message">
                           {dialog.message}
                        </p>
                     )}
                     <div className="app_dialog_actions">
                        {dialog.kind === 'confirm' && (
                           <button
                              ref={cancelRef}
                              type="button"
                              className="app_dialog_btn app_dialog_btn--ghost"
                              onClick={() => close(false)}
                           >
                              {dialog.cancelLabel}
                           </button>
                        )}
                        <button
                           ref={confirmRef}
                           type="button"
                           className={`app_dialog_btn ${dialog.kind === 'confirm' && dialog.tone === 'danger' ? 'app_dialog_btn--danger' : 'app_dialog_btn--primary'}`}
                           onClick={() => close(true)}
                        >
                           {dialog.confirmLabel}
                        </button>
                     </div>
                  </div>
               </div>,
               document.body,
            )}
      </DialogContext.Provider>
   );
};
