/** Everything the SDK needs to know about one network. */
export interface Deployment {
  network: "testnet" | "mainnet";
  /** Original id of the `notyeti` package: types and calls both use it. */
  core: string;
  /** Current id of the Cetus adapter package. */
  adapter: string;
  registry: string;
  levelBook: string;
  /** The permission to add waiting time. Held by Lofi's service, useless to anyone else. */
  lofiCap: string;
  /** Cetus' own package (current version) and its shared config. */
  cetus: string;
  cetusConfig: string;
  markets: Market[];
  /** Testnet only: a tap that hands out practice money. */
  tap?: { package: string; object: string };
  /** Private trading diary, where it's available. */
  diary?: DiaryConfig;
}

export interface DiaryConfig {
  /** The `notyeti_diary` package. Immutable, so nobody can change who may read. */
  package: string;
  /** Seal key servers, and how many of them have to agree to open a page. */
  servers: { objectId: string; aggregatorUrl?: string; weight: number }[];
  threshold: number;
  /** Walrus: where pages are uploaded and read, and for how many epochs they're kept. */
  publisher: string;
  aggregator: string;
  epochs: number;
}

/** One DEX pool, seen from the trader's side. */
export interface Market {
  pool: string;
  /** What the igloo pays with. */
  quote: CoinInfo;
  /** What is bought and sold. */
  base: CoinInfo;
  /** True if `base` is the pool's coin A. */
  baseIsA: boolean;
}

export interface CoinInfo {
  type: string;
  symbol: string;
  decimals: number;
}
