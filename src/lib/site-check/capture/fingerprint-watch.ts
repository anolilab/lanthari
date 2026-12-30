/**
 * Installed in every browser context before a page script runs. Counts calls to two browser interfaces that fingerprinting
 * scripts use: `HTMLCanvasElement.prototype.toDataURL` and the construction of an audio context. Counts only, no call
 * arguments or results, and it never blocks the call. The page's own function objects keep working; an error while
 * installing is swallowed so a page is never changed by the watcher.
 */

const installFingerprintWatch = (): void => {
    try {
        const target = window as unknown as {
            __lanthariProbe?: { audioContext: number; canvasToDataURL: number };
            AudioContext?: typeof AudioContext;
            webkitAudioContext?: typeof AudioContext;
        };

        if (target.__lanthariProbe !== undefined) {
            return;
        }

        const store = { audioContext: 0, canvasToDataURL: 0 };

        target.__lanthariProbe = store;

        const proto = window.HTMLCanvasElement?.prototype;
        const original = proto?.toDataURL;

        if (proto && typeof original === "function") {
            proto.toDataURL = function (this: HTMLCanvasElement, ...args: Parameters<HTMLCanvasElement["toDataURL"]>): string {
                store.canvasToDataURL += 1;

                return original.apply(this, args);
            };
        }

        const OriginalAudio = target.AudioContext ?? target.webkitAudioContext;

        if (typeof OriginalAudio === "function") {
            class WatchedAudio extends OriginalAudio {
                public constructor(...args: ConstructorParameters<typeof AudioContext>) {
                    super(...args);
                    store.audioContext += 1;
                }
            }

            target.AudioContext = WatchedAudio;

            if (target.webkitAudioContext !== undefined) {
                target.webkitAudioContext = WatchedAudio;
            }
        }
    } catch {
        // The watcher is an observation aid only; a page must load whatever happens here.
    }
};

export { installFingerprintWatch };
