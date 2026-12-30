import { createCsrfMiddleware, createStart } from "@tanstack/react-start";

import linguiMiddleware from "./middleware/lingui-middleware";

/** Server functions are same-origin RPC endpoints: a request from another site (by `Sec-Fetch-Site`, `Origin` or `Referer`) answers 403. Page requests are not filtered. */
const csrfMiddleware = createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === "serverFn" });

// eslint-disable-next-line import/prefer-default-export
export const startInstance = createStart(() => ({ requestMiddleware: [csrfMiddleware, linguiMiddleware] }));
