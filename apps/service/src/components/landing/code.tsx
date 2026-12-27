import type { ReactNode } from "react";

/** An address or path inside a sentence. */
export const Code = ({ children }: { children: ReactNode }): ReactNode => (
    <code className="bg-tint px-1.5 py-px font-mono text-[0.9em] break-words">{children}</code>
);
