import { forwardRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

const control = "w-full rounded-lg border bg-background px-3 text-sm text-foreground placeholder:text-muted/60 focus:border-primary/60 focus:outline-none disabled:opacity-50";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => <input ref={ref} className={cn(control, "h-9", className)} {...props} />);
Input.displayName = "Input";

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...props }, ref) => <textarea ref={ref} className={cn(control, "min-h-24 py-2", className)} {...props} />);
Textarea.displayName = "Textarea";

interface SelectProps<T extends string> extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange" | "value"> {
  value: T;
  options: readonly T[];
  labels?: Partial<Record<T, string>>;
  onValueChange: (value: T) => void;
}

export function Select<T extends string>({ value, options, labels, onValueChange, className, ...props }: SelectProps<T>) {
  return (
    <select className={cn(control, "h-9 capitalize", className)} value={value} onChange={(event) => onValueChange(event.target.value as T)} {...props}>
      {options.map((option) => (
        <option key={option} value={option}>
          {labels?.[option] ?? option}
        </option>
      ))}
    </select>
  );
}

export function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium text-muted">{label}</span>
      {children}
      {error ? <span role="alert" className="block text-xs text-danger">{error}</span> : null}
    </label>
  );
}
