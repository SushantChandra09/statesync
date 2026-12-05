import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

const buttonVariants = cva("inline-flex shrink-0 items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:pointer-events-none disabled:opacity-45", {
  variants: {
    variant: {
      primary: "bg-primary text-background hover:bg-primary/90",
      secondary: "border bg-raised text-foreground hover:bg-border",
      ghost: "text-muted hover:bg-raised hover:text-foreground",
      danger: "border border-danger/40 bg-danger/10 text-danger hover:bg-danger/20",
    },
    size: { sm: "h-8 px-3 text-xs", md: "h-9 px-4 text-sm", lg: "h-11 px-6 text-sm", icon: "h-8 w-8" },
  },
  defaultVariants: { variant: "secondary", size: "md" },
});

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants> & { asChild?: boolean };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, asChild, type = "button", ...props }, ref) => {
  const Component = asChild ? Slot : "button";
  return <Component ref={ref} type={asChild ? undefined : type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
});
Button.displayName = "Button";
