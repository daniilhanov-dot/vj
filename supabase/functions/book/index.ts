import { handleBook } from '../_shared/handlers.ts';
import { makeDeps } from '../_shared/deps.ts';

Deno.serve((req) => handleBook(req, makeDeps()));
