import { clsx } from "clsx";
import { forwardRef, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";

export function Label({ htmlFor, children, hint }: { htmlFor: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 flex items-baseline justify-between gap-2 text-[13.5px] font-medium text-ink-2">
      <span>{children}</span>
      {hint ? <span className="font-normal text-ink-3">{hint}</span> : null}
    </label>
  );
}

const fieldBase =
  "w-full rounded-[5px] border border-rule-strong bg-surface text-ink placeholder:text-ink-4 transition-[border-color,box-shadow] duration-150 hover:border-ink-4 focus:border-focus focus:outline-none focus:ring-[3px] focus:ring-focus/15 aria-[invalid=true]:border-danger";

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function TextInput(
  { className, ...props },
  ref,
) {
  return <input ref={ref} className={clsx(fieldBase, "h-9 px-3 text-sm", className)} {...props} />;
});

export const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function TextArea(
  { className, ...props },
  ref,
) {
  return <textarea ref={ref} className={clsx(fieldBase, "px-3 py-2.5 text-sm", className)} {...props} />;
});
