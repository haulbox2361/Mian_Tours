"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import type { FieldDef, FormValues } from "@/lib/admin-form";
import type { ActionResult } from "@/lib/errors";
import { useCanWrite } from "./access";
import { PhotoUpload } from "./photo-upload";
import { cn } from "@/lib/cn";

export type FormActionResult = ActionResult<{ redirectTo?: string; message?: string } | undefined>;
type Props = {
  fields: readonly FieldDef[];
  initial?: FormValues;
  action: (fd: FormData) => Promise<FormActionResult>;
  submitLabel?: string;
  successMessage?: string;
  /** Navigate here after a successful save (unless the action returns its own redirectTo). */
  redirectTo?: string;
  cancelHref?: string;
  /** Clear the fields after a successful save (for "add a note" style forms). */
  resetOnSuccess?: boolean;
};

const asString = (v: FormValues[string] | undefined) => (typeof v === "string" ? v : "");

/**
 * Generic admin form. Submits through a server action WITHOUT resetting the fields on an error (React would clear them),
 * shows per-field server errors, and refreshes the page data after a save. All validation is repeated on the server.
 */
export function AdminForm({ fields, initial = {}, action, submitLabel = "Save", successMessage = "Saved.", redirectTo, cancelHref, resetOnSuccess }: Props) {
  const router = useRouter();
  const canWrite = useCanWrite();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [live, setLive] = useState<Record<string, string>>(() => {
    const o: Record<string, string> = {};
    for (const f of fields) {
      if (f.type === "checkbox") o[f.name] = initial[f.name] === true ? "true" : "false";
      else if (f.type === "select") o[f.name] = asString(initial[f.name]);
    }
    return o;
  });

  const visible = (f: FieldDef) => !f.showWhen || f.showWhen.in.includes(live[f.showWhen.field] ?? "");

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    setMessage(null);
    startTransition(async () => {
      const res = await action(fd);
      if (res.ok) {
        setErrors({});
        if (resetOnSuccess) form.reset();
        setMessage({ tone: "ok", text: res.data?.message ?? successMessage });
        const to = res.data?.redirectTo ?? redirectTo;
        if (to) router.push(to); else router.refresh();
      } else {
        setErrors(res.fieldErrors ?? {});
        setMessage({ tone: "error", text: res.error });
      }
    });
  }

  const shown = fields.filter(visible).map((f, i, all) => ({ f, heading: f.section && f.section !== all[i - 1]?.section ? f.section : null }));
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-busy={pending}>
      <fieldset disabled={!canWrite} className="grid min-w-0 gap-5 sm:grid-cols-2">
        {shown.map(({ f, heading }) => {
          const err = errors[f.name]?.[0];
          const span = f.wide || f.type === "textarea" || f.type === "lines" || f.type === "checkboxes" ? "sm:col-span-2" : "";
          let control: React.ReactElement<{ id?: string }> | undefined;
          const d = initial[f.name];
          let el: React.ReactElement;
          switch (f.type) {
            case "hidden": return <input key={f.name} type="hidden" name={f.name} defaultValue={asString(d)} />;
            case "textarea": control = <Textarea name={f.name} rows={f.rows ?? 4} defaultValue={asString(d)} placeholder={f.placeholder} />; break;
            case "lines": control = <Textarea name={f.name} rows={f.rows ?? 5} defaultValue={Array.isArray(d) ? d.join("\n") : asString(d)} placeholder={f.placeholder ?? "One item per line"} />; break;
            case "select":
              control = (
                <Select name={f.name} defaultValue={asString(d)} onChange={(e) => setLive((s) => ({ ...s, [f.name]: e.target.value }))}>
                  {!f.required && <option value="">None</option>}
                  {f.required && asString(d) === "" && <option value="" disabled>Choose…</option>}
                  {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </Select>
              ); break;
            case "checkbox":
              el = (
                <div className={cn("flex items-start gap-3", span)}>
                  <input id={`f-${f.name}`} type="checkbox" name={f.name} defaultChecked={d === true} className="mt-1 size-4 accent-brand"
                    onChange={(e) => setLive((s) => ({ ...s, [f.name]: e.target.checked ? "true" : "false" }))} />
                  <label htmlFor={`f-${f.name}`} className="text-sm"><span className="font-medium">{f.label}</span>{f.hint && <span className="block text-muted">{f.hint}</span>}</label>
                </div>
              );
              break;
            case "checkboxes":
              el = (
                <fieldset className={cn("space-y-2", span)}>
                  <legend className="text-sm font-medium">{f.label}</legend>
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    {f.options?.map((o) => (
                      <label key={o.value} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" name={f.name} value={o.value} defaultChecked={Array.isArray(d) && d.includes(o.value)} className="size-4 accent-brand" />{o.label}
                      </label>
                    ))}
                  </div>
                  {f.hint && !err && <p className="text-sm text-muted">{f.hint}</p>}
                  {err && <p role="alert" className="text-sm text-danger">{err}</p>}
                </fieldset>
              );
              break;
            default: {
              const type = f.type === "date" ? "date" : f.type === "url" ? "url" : "text";
              const inputMode = f.type === "money" || f.type === "percent" ? "decimal" : f.type === "number" ? "numeric" : undefined;
              control = <Input name={f.name} type={type} inputMode={inputMode} defaultValue={asString(d)} placeholder={f.placeholder} autoComplete="off" />;
            }
          }
          if (f.type !== "checkbox" && f.type !== "checkboxes") el = <div className={span}><Field label={f.label} hint={f.hint} error={err} required={f.required}>{control!}</Field>{canWrite && (f.name === "url" || /ImageUrl$/.test(f.name)) && <PhotoUpload field={f.name} />}</div>;
          return (
            <div key={f.name} className="contents">
              {heading && <h3 className="mt-2 border-b border-border pb-2 text-sm font-semibold uppercase tracking-wide text-muted sm:col-span-2">{heading}</h3>}
              {el!}
            </div>
          );
        })}
      </fieldset>
      <div className="flex flex-wrap items-center gap-3 pt-2">
        {canWrite ? <Button type="submit" loading={pending}>{submitLabel}</Button> : <p className="text-sm text-muted">View only. Your role cannot change this.</p>}
        {cancelHref && <a href={cancelHref} className="text-sm font-medium text-muted hover:text-foreground">Cancel</a>}
        <p role={message?.tone === "error" ? "alert" : "status"} className={cn("text-sm", message?.tone === "error" ? "text-danger" : "text-success")}>{message?.text}</p>
      </div>
    </form>
  );
}
