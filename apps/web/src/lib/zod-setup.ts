import { z } from 'zod';

// Zod otherwise probes for `new Function`, which our Content Security Policy forbids. Imported
// first in main.tsx, because schemas are created as soon as the pages are loaded.
z.config({ jitless: true });
