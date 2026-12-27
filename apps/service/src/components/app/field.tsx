import type { ReactNode } from "react";

import { Label } from "~/components/ui/label";

/** A labelled form control with optional hint and error, wired by id so a screen reader reads them with the control. */
export const Field = ({ children, error, hint, id, label }: { children: ReactNode; error?: string; hint?: ReactNode; id: string; label: string }): ReactNode => (
    <div className="grid gap-2">
        <Label className="font-semibold" htmlFor={id}>
            {label}
        </Label>
        {children}
        {hint ? (
            <p className="text-body-sm text-muted-foreground" id={`${id}-hint`}>
                {hint}
            </p>
        ) : undefined}
        {error ? (
            <p className="text-body-sm font-semibold text-destructive" id={`${id}-error`} role="alert">
                {error}
            </p>
        ) : undefined}
    </div>
);
