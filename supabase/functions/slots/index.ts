import { handleSlots } from '../_shared/handlers.ts';
import { makeDeps } from '../_shared/deps.ts';

Deno.serve((req) => handleSlots(req, makeDeps()));
