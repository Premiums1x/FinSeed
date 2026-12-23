import { X } from "lucide-react";
import { AlertDialog, Dialog } from "radix-ui";
import type { ReactNode } from "react";
import { Button } from "./button";

const veil = "fixed inset-0 z-40 bg-[#0c0a1a]/55 data-[state=open]:animate-[fade-in_200ms]";

export function BottomSheet({ open, onOpenChange, title, children }: { open: boolean; onOpenChange: (v: boolean) => void; title: string; children: ReactNode }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={veil} />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="day fixed inset-x-0 bottom-0 z-50 max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-[24px] bg-paper pb-[env(safe-area-inset-bottom)] outline-none data-[state=closed]:animate-[sheet-out_180ms_ease-in] data-[state=open]:animate-[sheet-in_300ms_cubic-bezier(.2,.8,.2,1)]"
        >
          <Dialog.Title className="sr-only">{title}</Dialog.Title>
          <Dialog.Close aria-label="关闭" className="absolute right-3 top-3 z-10 grid size-11 place-items-center rounded-full bg-field"><X className="size-5" /></Dialog.Close>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Confirm({ open, onOpenChange, title, body, action, onConfirm }: { open: boolean; onOpenChange: (v: boolean) => void; title: string; body: ReactNode; action: string; onConfirm: () => void }) {
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={veil} />
        <AlertDialog.Content className="day fixed left-1/2 top-1/2 z-50 w-[min(440px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-[24px] bg-paper p-7 outline-none">
          <AlertDialog.Title className="display text-2xl">{title}</AlertDialog.Title>
          <AlertDialog.Description asChild><div className="mt-3 text-ink-2">{body}</div></AlertDialog.Description>
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <AlertDialog.Cancel asChild><Button>取消</Button></AlertDialog.Cancel>
            <AlertDialog.Action asChild><Button variant="sun" onClick={onConfirm}>{action}</Button></AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
