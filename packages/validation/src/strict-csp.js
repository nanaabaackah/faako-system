// Import this first in a browser app whose CSP has no 'unsafe-eval'.
//
// zod probes `new Function("")` when the first object schema is defined, to
// decide whether it may generate a fast parser. The probe is caught, but the
// browser still reports a CSP violation. With `jitless` zod skips the probe and
// the generated parser; validation results are the same.
import { config } from "zod";

config({ jitless: true });
