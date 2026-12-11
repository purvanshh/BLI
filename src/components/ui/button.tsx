import { clsx } from "clsx";
import { forwardRef, type ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "ghost";
type Size = "sm" | "md" | "lg";

const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-accent text-accent-ink border border-accent hover:bg-[#173049] active:bg-[#12273c] disabled:bg-ink-4 disabled:border-ink-4",
  secondary:
    "bg-surface text-ink border border-rule-strong hover:border-ink-3 hover:bg-surface-sunk/60 active:bg-surface-sunk disabled:text-ink-4",
  ghost: "bg-transparent text-ink-2 border border-transparent hover:bg-surface-sunk hover:text-ink disabled:text-ink-4",
};

const SIZES: Record<Size, string> = {
  sm: "h-9 px-3 text-[13.5px] gap-1.5 max-sm:h-11",
  md: "h-10 px-4 text-[14px] gap-2 max-sm:h-11",
  lg: "h-12 px-6 text-[15px] gap-2",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", className, type = "button", ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={clsx(
        "btn-motion inline-flex items-center justify-center whitespace-nowrap rounded-[5px] font-medium disabled:cursor-not-allowed select-none",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    />
  );
});
