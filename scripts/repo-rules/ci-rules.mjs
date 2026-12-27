/** Rules for the workflows and the images the build starts from. */

/** The `ARG NAME=default` lines of a Dockerfile, so that `FROM ${NAME}` is judged by its default. */
const argDefaults = (text) => new Map([...text.matchAll(/^ARG\s+(\w+)=(\S+)/gmu)].map(([, name, value]) => [name, value]));

export const unpinnedBaseImageOrInstall = {
    check: (file) => {
        if (/(?:^|\/)Dockerfile[^/]*$/u.test(file.path)) {
            const args = argDefaults(file.text);
            const stages = new Set([...file.text.matchAll(/^FROM\s+(?:--platform=\S+\s+)?\S+\s+AS\s+(\S+)/gimu)].map(([, name]) => name));

            for (const match of file.text.matchAll(/^FROM\s+(?:--platform=\S+\s+)?(\S+)/gmu)) {
                const reference = /^\$\{?(\w+)\}?$/u.exec(match[1]);
                const image = reference ? (args.get(reference[1]) ?? match[1]) : match[1];

                if (!stages.has(image) && image !== "scratch" && !image.includes("@sha256:") && !(reference && !args.has(reference[1]))) {
                    file.report(match.index, `The base image ${image} is not pinned by digest, so a moved tag changes the build. Add @sha256:… to it.`);
                }
            }
        } else {
            // `pip install name` without a version; a requirements file, `-e` and a path are judged where they are.
            for (const match of file.text.matchAll(/\bpip3?\s+install\s+([^\n"|&;]*)/gu)) {
                const unpinned = match[1]
                    .trim()
                    .split(/\s+/u)
                    .filter((word) => !word.startsWith("-") && !/==|@|^\.|^\/|^\$/u.test(word));

                if (unpinned.length > 0 && !/(?:^|\s)(?:-r|--requirement|-e|--editable|--require-hashes)\s/u.test(` ${match[1]} `)) {
                    file.report(match.index, `pip install ${unpinned.join(" ")} has no version, so a new release changes the build. Pin it as name==version.`);
                }
            }
        }
    },
    files: (path) => /(?:^|\/)Dockerfile[^/]*$/u.test(path) || /^\.github\/workflows\/[^/]+\.ya?ml$/u.test(path),
    id: "unpinned-base-image-or-install",
    message: "A base image or a pip install is not pinned.",
};
