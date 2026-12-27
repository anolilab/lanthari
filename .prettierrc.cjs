// eslint-disable-next-line import/no-commonjs, @typescript-eslint/no-require-imports -- .cjs config file; Prettier requires CommonJS here
const config = require("@anolilab/prettier-config");

// eslint-disable-next-line import/no-commonjs -- .cjs config file; Prettier requires CommonJS here
module.exports = {
    ...config,
    plugins: ["prettier-plugin-tailwindcss"],
};
