// Everything the EllyD morning scan reads: the Focused dashboard's whole list (its funds, then its stocks).
import { POTTER_ALL } from "@/lib/potter/watchlist";

/** A copy of the dashboard's ETF list, kept equal by a test. */
export const ELLY_ETFS: readonly string[] = [
  "SPY", "QQQ", "IWM", "DIA", "TQQQ", "SQQQ", "SOXL", "SOXS", "UVXY", "VXX", "SPXL", "SPXU",
  "TNA", "TZA", "FAS", "FAZ", "TECL", "TECS", "FNGU", "FNGD", "LABU", "LABD", "BOIL", "KOLD",
  "YINN", "YANG", "EDC", "EDZ", "NUGT", "DUST", "JNUG", "JDST", "GUSH", "DRIP", "NRGU", "NRGD",
  "XLF", "XLK", "XLE", "XLV", "XLI", "XLP", "XLU", "XLY", "XLB", "XLRE", "XLC", "SMH",
  "SOXX", "ARKK", "TLT", "HYG", "GLD", "SLV", "USO", "UNG", "KRE", "XBI", "XOP", "GDX",
  "GDXJ", "URA", "TAN", "LIT", "XRT", "ITA", "JETS", "IGV", "FDN",
];
export const SCAN_UNIVERSE: readonly string[] = [...new Set([...ELLY_ETFS, ...POTTER_ALL])];

/**
 * Company size for the Small cap / Large cap filter. The price feed carries no market value, so this is a
 * hand-kept list of the stocks under roughly $10 billion (the user's cutoff); every other stock is large, funds are neither.
 */
export const SMALL_CAPS: ReadonlySet<string> = new Set([
  "TSEM", "PATH", "AI", "SOUN", "BBAI", "UPST", "MARA", "RIOT", "CLSK", "PTON", "U", "LYFT", "GME", "AMC", "DJT", "OPEN",
  "LUNR", "JOBY", "ACHR", "IONQ", "RGTI", "QBTS", "LCID", "NIO", "HIMS", "CRSP", "BEAM", "NTLA", "BE", "ENPH", "CROX",
  "NCLH", "AAL", "BILI", "FUTU",
]);
const FUNDS: ReadonlySet<string> = new Set(ELLY_ETFS);
export type Cap = "SMALL" | "LARGE" | "FUND";
export const capOf = (symbol: string): Cap => (FUNDS.has(symbol) ? "FUND" : SMALL_CAPS.has(symbol) ? "SMALL" : "LARGE");

/** The "Mag 7 + AVGO" view: the Focused dashboard's Mag 7 tab, in its order (kept equal by a test). */
export const MAG7_BOARD: string[] = ["AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "TSLA", "AVGO"];
/** Always on the board beside SPY and QQQ, so their early setups are read from the first candle: IWM and the Mag 7 + AVGO. */
export const EARLY_CORE: string[] = ["IWM", ...MAG7_BOARD];
