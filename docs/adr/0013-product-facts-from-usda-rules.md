# Product facts are derived from USDA by rules and kept in a second seed file

Shopping and unit conversion need per-piece weight, density, a Store Section and a Pantry Staple default for each Product. The same curation script that writes `usda-products.json` derives them and writes `packages/db/seed/product-facts.json`, keyed by FDC id; the import joins the two files. There is no hand-made table per Product. The rules are code with tests (`packages/db/src/products/facts.ts`):

- **Per-piece weight** comes from USDA household measures: a "medium" piece first, then an unsized piece ("clove", "fruit", Foundation's "Onion"), then large, small, other sizes, and a slice last. Weight, volume, serving and part-of-a-piece measures never count. Products with no such measure (oil, flour, milk) have none.
- **Density** comes from the largest plain volume measure ("cup", "tbsp", "milliliter"); "cup, chopped" does not count.
- When the curation keeps a Foundation food over an SR Legacy food with the same name, the SR Legacy measures fill in what the Foundation food lacks (Foundation records rarely list pieces).
- **Store Section** comes from the USDA category, overridden by name rules (frozen, canned, juices, flour and sugar for baking, and so on).
- **Pantry Staple** is every dried spice and herb (salt and vinegar are in that USDA category), plus cooking oils, sugars, all-purpose flour, leavening, cornstarch and soy sauce.

Store Sections are a fixed list of keys in `packages/shared` (`STORE_SECTIONS`), with names in the 10 UI languages next to them. The database stores the key, and a check constraint keeps it on the list. The facts live in a separate file so that changing the rules shows up as a reviewable diff of facts only.

## Consequences

- A wrong fact is fixed by changing a rule and re-running `usda:curate`. Re-running the import overwrites facts stored in the database.
- Adding a Store Section needs a migration for the check constraint and a name in every language. Removing or renaming one needs a data migration.
- Per-piece weight is approximate (USDA's "medium"); a Household cannot change it yet.
