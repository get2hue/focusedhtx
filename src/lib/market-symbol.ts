import { z } from "zod";

export const customMarketSymbol = z.string().regex(/^[A-Z][A-Z0-9]{0,9}(?:[.-][A-Z0-9]{1,4})?$/);