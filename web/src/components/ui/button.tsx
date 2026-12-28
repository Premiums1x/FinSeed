import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full font-bold transition-[background-color,color,transform,box-shadow] duration-150 active:scale-[.97] disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-[1.15em] [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        sun: "bg-sun text-on-sun hover:bg-[#ffd55c] disabled:bg-line disabled:text-ink-2 disabled:opacity-100",
        ink: "bg-ink text-paper hover:opacity-88",
        paper: "bg-paper text-ink hover:bg-field",
        soft: "bg-ink/8 text-ink hover:bg-ink/14",
        ghost: "text-ink hover:bg-ink/8",
      },
      size: { sm: "h-9 px-4 text-sm", default: "h-11 px-5 text-[15px]", lg: "h-14 px-7 text-[17px]", icon: "size-11" },
    },
    defaultVariants: { variant: "soft", size: "default" },
  },
);

export function Button({ className, variant, size, asChild, ...props }: ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp {...(asChild ? {} : { type: "button" as const })} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
