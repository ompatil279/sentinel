"use client";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { Moon, Sun, ShieldCheck, X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
const styles = cva("control", {
  variants: { variant: { default: "solid", outline: "outline-control" } },
  defaultVariants: { variant: "default" },
});
export function Button({
  variant,
  className,
  ...props
}: ComponentProps<"button"> & VariantProps<typeof styles>) {
  return (
    <button
      type="button"
      className={cn(styles({ variant }), className)}
      {...props}
    />
  );
}
export function Navigation({ children }: { children: ReactNode }) {
  return (
    <header>
      <nav className="wrap bar" aria-label="Main">
        <Link className="brand flex items-center gap-2" href="/">
          <ShieldCheck color="var(--cyan)" size={30} />
          Sentinel <span>AI</span>
        </Link>
        {children}
        <Button
          variant="outline"
          aria-label="Switch theme"
          onClick={() => {
            const root = document.documentElement;
            const theme = root.dataset.theme === "light" ? "dark" : "light";
            root.dataset.theme = theme;
            try {
              localStorage.setItem("sentinel-theme", theme);
            } catch {
              /* Storage disabled. Use in-memory preference. */
            }
          }}
        >
          <Sun size={17} className="sun" />
          <Moon size={17} className="moon" />
        </Button>
      </nav>
    </header>
  );
}
export function Card({ className, ...props }: ComponentProps<"section">) {
  return <section className={cn("card", className)} {...props} />;
}
export type Severity = "Critical" | "High" | "Medium" | "Low";
export function Badge({ level }: { level: Severity }) {
  return (
    <span className="level" data-level={level}>
      {level}
    </span>
  );
}
export function Table({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <table aria-label={label} className="data-table">
      {children}
    </table>
  );
}
export function DetailDialog({
  trigger,
  title,
  description,
  children,
}: {
  trigger: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <Button variant="outline">{trigger}</Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Dialog.Content className="popup">
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description>{description}</Dialog.Description>
          {children}
          <Dialog.Close asChild>
            <Button variant="outline" aria-label="Close">
              <X size={16} />
            </Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Trend({ values, label }: { values: number[]; label: string }) {
  if (!values.length) return <div role="status">No observations</div>;
  const max = Math.max(1, ...values);
  return (
    <div
      className="trend"
      role="img"
      aria-label={label + ": " + values.join(", ")}
    >
      {values.map((v, i) => (
        <span
          key={i}
          title={String(v)}
          style={{ height: (v / max) * 100 + "%" }}
        />
      ))}
    </div>
  );
}
