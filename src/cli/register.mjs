// eslint-disable-next-line n/no-unsupported-features/node-builtins -- the command line check runs on Node 24, where this works
import { register } from "node:module";

register("./alias-loader.mjs", import.meta.url);
