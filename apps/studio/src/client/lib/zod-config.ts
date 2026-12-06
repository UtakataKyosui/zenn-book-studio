import { config } from "zod";

// Zod probes `new Function` to compile faster parsers. Under the online version's CSP the probe
// is reported as a violation even though zod handles the failure, so skip it.
config({ jitless: true });
