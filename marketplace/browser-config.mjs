import { z } from 'zod';

// Configure Zod before any schemas load. The offline viewer disallows dynamic code.
if (typeof document !== 'undefined') z.config({ jitless: true });
