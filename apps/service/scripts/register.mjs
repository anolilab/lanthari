// eslint-disable-next-line n/no-unsupported-features/node-builtins -- the scripts run on Node 24, where this works
import { registerHooks } from "node:module";

import { resolve } from "./loader.mjs";

registerHooks({ resolve });
