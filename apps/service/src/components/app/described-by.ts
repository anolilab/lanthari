export const describedBy = (id: string, { error, hint }: { error?: string; hint?: boolean }): string | undefined => {
    const ids = [hint ? `${id}-hint` : undefined, error ? `${id}-error` : undefined].filter(Boolean);

    return ids.length > 0 ? ids.join(" ") : undefined;
};
