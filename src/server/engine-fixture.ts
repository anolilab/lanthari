import type { ResolveAddresses } from "@/lib/public-url/guard";

/** For the tests of the engine's server: every name resolves to one public address, so a request is never judged by live DNS. */
const publicResolver: ResolveAddresses = async () => [{ address: "93.184.216.34" }];

export { publicResolver };
