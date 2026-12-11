import { clsx } from "clsx";
import { forwardRef, type ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "ghost" | "quiet";
type Size = "sm" | "md" | "lg";

const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-accent text-accent-ink border border-accent hover:bg-[#173049] active:bg-[#12273c] disabled:bg-ink-4 disabled:border-ink-4",
  secondary:
    "bg-surface text-ink border border-rule-strong hover:border-ink-3 hover:bg-surface-sunk/60 active:bg-surface-sunk disabled:text-ink-4",
  ghost: "bg-transparent text-ink-2 border border-transparent hover:bg-surface-sunk hover:text-ink disabled:text-ink-4",
  quiet: "bg-transparent text-ink-3 border border-transparent hover:text-ink underline-offset-4 hover:underline px-0!",
};

const SIZES: Record<Size, string> = {
  sm: "h-8 px-2.5 text-[13px] gap-1.5",
  md: "h-9 px-3.5 text-sm gap-2",
  lg: "h-11 px-5 text-[15px] gap-2",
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
        "inline-flex items-center justify-center whitespace-nowrap rounded-[5px] font-medium transition-colors duration-150 disabled:cursor-not-allowed select-none",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    />
  );
});
