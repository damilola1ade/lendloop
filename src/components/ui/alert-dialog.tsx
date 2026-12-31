"use client";
import { XIcon } from "lucide-react";
import { AlertDialog as Primitive } from "radix-ui";
import { cn } from "../cn";
export const AlertDialog = Primitive.Root;
export const AlertDialogTitle = Primitive.Title;
export const AlertDialogDescription = Primitive.Description;
export function AlertDialogContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay
        data-slot="dialog-overlay"
        className="fixed inset-0 z-50 bg-black/50"
      />
      <Primitive.Content
        data-slot="dialog-content"
        className={cn(
          "bg-background outline-none overlay fixed top-1/2 left-1/2 z-50 -translate-x-1/2 -translate-y-1/2",
          className,
        )}
        {...props}
      >
        {children}
        <Primitive.Cancel data-slot="dialog-close" className="absolute">
          <XIcon />
          <span className="sr-only">Close</span>
        </Primitive.Cancel>
      </Primitive.Content>
    </Primitive.Portal>
  );
}
