/** Anchors from a list of base ids: a base that repeats gets `-2`, `-3` and so on, so every anchor on a page is its own. */
export const uniqueIds = (bases: readonly string[]): string[] => {
    const taken = new Set<string>();

    return bases.map((base) => {
        let id = base;

        for (let number = 2; taken.has(id); number += 1) {
            id = `${base}-${number}`;
        }

        taken.add(id);

        return id;
    });
};
