export { createDb, type Db } from "./client.js";
export { migrateDb } from "./migrate.js";
export { importProducts } from "./products/import.js";
export { importProductNames } from "./products/import-names.js";
export {
  TEXT_SEARCH_CONFIGS,
  TRANSLATED_LANGUAGES,
  type TranslatedLanguage,
} from "./products/languages.js";
export { type ProductNames, readProductNames } from "./products/names.js";
export {
  type DbTx,
  likeLiteral,
  matchingProductIds,
  type ProductSearchOptions,
  type ProductSearchResult,
  searchProducts,
  toPrefixTsQuery,
  withTypoTolerance,
} from "./products/search.js";
export { type ProductRow, readProductSeed } from "./products/seed.js";
export type { ProductSeed } from "./products/usda.js";
export * as schema from "./schema/index.js";
