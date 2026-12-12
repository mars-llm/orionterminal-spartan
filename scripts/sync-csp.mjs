// Compatibility entry point: both markup and CSP hashes come from the same build.
import { writeApp } from './build-app.mjs';

await writeApp();
