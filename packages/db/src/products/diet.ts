import { ALLERGIES, type Allergy, type DietType } from "@foodie/shared";

/** What a Product tells the diet and allergen filters (ADR 0040). */
export interface DietFacts {
  /** The strictest diet the Product fits: vegan, else vegetarian, else pescatarian, else omnivore. */
  diet: DietType;
  /** Allergens the Product contains, or may contain when its name leaves it open. */
  allergens: Allergy[];
}

// The rules read the USDA category and the USDA name, which lists what a food is made of
// ("Soup, chicken noodle", "Cookies, butter"). When a name leaves it open, they lean towards
// "contains": a missed allergen is worse than a hidden Recipe.

const MEAT_CATEGORIES = new Set([
  "Beef Products",
  "Pork Products",
  "Poultry Products",
  "Lamb, Veal, and Game Products",
  "Sausages and Luncheon Meats",
]);
const FISH_CATEGORY = "Finfish and Shellfish Products";
const DAIRY_EGG_CATEGORY = "Dairy and Egg Products";
const BAKED_CATEGORY = "Baked Products";
/** Categories of composite foods, where chocolate usually means milk chocolate. */
const SWEET_CATEGORIES = new Set(["Sweets", "Snacks", BAKED_CATEGORY]);

/** Plant names that sound like an animal food or a dish, removed before every rule runs. */
const MISLEADING_PLANTS =
  /\b(oyster mushrooms?|mushrooms?, (king )?oyster|vegetable oyster|squash, summer, scallop|scallop squash|custard-apple|bread and butter pickles|pie pumpkin|pumpkin pie (spice|mix)|hot dog relish|pickle relish, hot dog|poultry seasoning|butternut squash|squash, winter, (butternut|spaghetti)|spaghetti squash)\b/g;
/** Names that look like milk but are not, removed before the milk rules run. */
const NOT_MILK =
  /\b(coconut (milk|cream)|(soy|almond|rice|oat|cashew|hazelnut) ?milk|soymilk|(peanut|nut|almond|cashew|seed|sesame|cocoa|apple|shea) butter|butter ?beans?|cream of tartar|cream soda|without milk)\b/g;
/** Names that look like meat but are not. */
const NOT_MEAT_WORDS = /\b((coconut|crab|lobster|nut) meat|meat extender|meatless)\b/g;
/** Names that look like gluten but are not. */
const NOT_GLUTEN =
  /\b(ginger ale|root beer|sauce, pasta|pasta sauce|spaghetti sauce|spaghetti\/marinara|syrups?, table blends, pancake|tortilla chips)\b/g;

const NOT_MEAT = /\b(vegetarian|vegan|imitation)\b/;
const MEAT =
  /\b(beef|pork|ham|bacon|chicken|turkey|duck|goose|veal|lamb|mutton|venison|bison|buffalo|elk|rabbit|meat|meats|sausages?|salami|pepperoni|bologna|frankfurters?|hot dogs?|jerky|lard|tallow|suet|gelatins?|marshmallows?|gummy|chorizo|prosciutto|pastrami|giblets|poultry|chitterlings|drippings|oxtail|tripe|pork skins)\b/;
/** Broth, stock and gravy are made from meat unless the name says otherwise. */
const BROTH = /\b(broth|stock|bouillon|gravy)\b/;
const NOT_MEAT_BROTH = /\b(vegetable|fish|clam|seafood|shrimp)\b/;

const SHELLFISH =
  /\b(shrimps?|prawns?|crabs?|crabmeat|lobsters?|crayfish|crawfish|clams?|mussels?|oysters?|scallops?|squid|octopus|cuttlefish|abalone|whelks?|snails?|conch|krill|langoustines?|calamari|shellfish|seafood)\b/;
const FISH =
  /\b(fish|fishes|anchov(y|ies)|salmon|tuna|cod|haddock|halibut|herring|mackerel|sardines?|trout|tilapia|pollock|catfish|caviar|roe|surimi|worcestershire|caesar|seafood|dashi|bonito)\b/;

const MILK =
  /\b(milk|milks|cheeses?|butter|buttermilk|cream|creamed|bisque|pesto|yogurts?|yoghurts?|whey|casein|caseinate|ghee|kefir|curds?|ricotta|mozzarella|cheddar|parmesan|feta|lactose|custards?|puddings?|ice creams?|fudge|caramels?|butterscotch|nougat|ranch|alfredo|bechamel|au gratin|scalloped|cheesecake|eggnog|latte|cappuccino|malted|margarine|margarine-like)\b/;
const LACTOSE_FREE = /\blactose[- ](free|reduced)\b/;
const CHOCOLATE = /\bchocolate\b/;
const UNSWEETENED_CHOCOLATE = /\bbaking chocolate\b|\bchocolate, unsweetened\b/;

const EGGS =
  /\b(eggs?|egg ?nog|eggnog|mayonnaise|meringues?|custards?|french toast|hollandaise|aioli|caesar|tartar sauce|souffle|quiche|sauce, tartar|brioche|challah|thousand island)\b|\bpasta, fresh/;

/** Words that mean gluten whatever else the name says. */
const GLUTEN =
  /\b(wheat|barley|rye|spelt|kamut|triticale|semolina|durum|farina|bulgu?h?r|couscous|seitan|gluten|malt|malted|oats?|oatmeal|beer|ale|lager|soy sauce|shoyu|teriyaki|panko|graham|matzo|pita|croissants?|bagels?|pretzels?|muffins?|pancakes?|waffles?|doughnuts?|croutons?|stuffing|dumplings?|wontons?|ramen|udon|lasagna|ravioli|tortellini|gnocchi|spaghetti|macaroni|pasta|breads?|breaded|breadcrumbs|crumbs|pastry|pastries|pies?|cookies?|biscuits?|brownies?|scones?|strudel|eclairs?|phyllo|filo|dough|wafers?|piecrust|roux|gravy|batter|cereal|granola)\b/;
/** Words that mean gluten unless the name names a gluten-free grain instead. */
const MAYBE_GLUTEN = /\b(flour|noodles|crackers?|cakes?|tortillas?|bran|rolls?|buns?)\b/;
const GLUTEN_FREE_GRAIN =
  /\b(rice|corn|cornmeal|potato|soy|chickpea|garbanzo|quinoa|millet|sorghum|masa|buckwheat|teff|amaranth|cassava|tapioca|arrowroot|almond|coconut|peanut|sesame|carob|lupin|banana|chestnut|acorn)\b/;
const GLUTEN_FREE = /\bgluten[- ]free\b/;

/** Sweet baked goods: assumed to contain milk and eggs even when the name does not say so. */
const ENRICHED_BAKED =
  /\b(cakes?|cookies?|pastry|pastries|muffins?|pancakes?|waffles?|croissants?|doughnuts?|sweet rolls?|pies?|brioche|biscuits?|french toast|coffeecakes?|danish|eclairs?|cream puffs?|brownies?|scones?|strudel|turnovers?|crepes?|popovers?|cornbread|challah|sponge)\b/;

const PEANUTS = /\bpeanuts?\b/;
const TREE_NUTS =
  /\b(almonds?|cashews?|walnuts?|pecans?|pistachios?|hazelnuts?|filberts?|macadamias?|brazil ?nuts|brazilnuts|pine ?nuts|pinyon|pignolia|chestnuts?|beechnuts|butternuts|hickory ?nuts|hickorynuts|ginkgo|praline|marzipan|pesto|gianduja|amaretto|nougat)\b/;
/** "With nuts" does not say which: both peanuts and tree nuts. */
const ANY_NUTS = /\b(nuts|nut|trail mix)\b/;
const SOY =
  /\b(soy|soya|soybeans?|soymilk|tofu|tempeh|edamame|miso|natto|okara|tamari|shoyu|teriyaki|lecithin|textured vegetable protein|meat extender|hydrolyzed vegetable protein)\b/;
const SESAME = /\b(sesame|tahini|halvah?|hummus|benne)\b/;
const HONEY = /\bhoney\b/;

/** Derives a Product's diet and allergens from its USDA name and category. */
export function dietFacts(usdaName: string, category: string): DietFacts {
  const name = usdaName.trim().toLowerCase().replace(MISLEADING_PLANTS, " ");
  const milkName = name.replace(NOT_MILK, " ");
  const meatName = name.replace(NOT_MEAT_WORDS, " ");
  const glutenName = name.replace(NOT_GLUTEN, " ");
  const allergens = new Set<Allergy>();

  const inFishCategory = category === FISH_CATEGORY;
  if (SHELLFISH.test(name)) allergens.add("shellfish");
  if ((inFishCategory && !SHELLFISH.test(name)) || FISH.test(name)) allergens.add("fish");

  const isEgg = category === DAIRY_EGG_CATEGORY && /^eggs?\b|^egg,/.test(name);
  const milk =
    (category === DAIRY_EGG_CATEGORY && !isEgg) ||
    MILK.test(milkName) ||
    (SWEET_CATEGORIES.has(category) && CHOCOLATE.test(name) && !UNSWEETENED_CHOCOLATE.test(name)) ||
    (category === BAKED_CATEGORY && ENRICHED_BAKED.test(name));
  if (milk) {
    allergens.add("milk");
    if (!LACTOSE_FREE.test(name)) allergens.add("lactose");
  }
  if (isEgg || EGGS.test(name) || (category === BAKED_CATEGORY && ENRICHED_BAKED.test(name))) {
    allergens.add("eggs");
  }

  if (!GLUTEN_FREE.test(name)) {
    const maybe = MAYBE_GLUTEN.test(glutenName) && !GLUTEN_FREE_GRAIN.test(glutenName);
    if (GLUTEN.test(glutenName) || maybe || category === BAKED_CATEGORY) allergens.add("gluten");
  }

  const peanuts = PEANUTS.test(name);
  const treeNuts = TREE_NUTS.test(name);
  if (peanuts) allergens.add("peanuts");
  if (treeNuts) allergens.add("tree_nuts");
  // "With nuts" or "mixed nuts" does not say which: both. Coconut is not a tree nut here.
  if (ANY_NUTS.test(name) && (/\bmixed\b/.test(name) || (!peanuts && !treeNuts))) {
    if (!/\bcoconut\b/.test(name) || /\bmixed\b/.test(name)) {
      allergens.add("peanuts");
      allergens.add("tree_nuts");
    }
  }
  if (SOY.test(name)) allergens.add("soy");
  if (SESAME.test(name)) allergens.add("sesame");

  const meat =
    !NOT_MEAT.test(name) &&
    !/\bmeatless\b/.test(name) &&
    // A duck or quail egg is still an egg.
    !isEgg &&
    (MEAT_CATEGORIES.has(category) ||
      MEAT.test(meatName) ||
      (BROTH.test(name) && !NOT_MEAT_BROTH.test(name)));
  const diet: DietType = meat
    ? "omnivore"
    : allergens.has("fish") || allergens.has("shellfish")
      ? "pescatarian"
      : allergens.has("milk") || allergens.has("eggs") || HONEY.test(name)
        ? "vegetarian"
        : "vegan";

  // Same order as ALLERGIES, so stored arrays read the same way everywhere.
  return { diet, allergens: ALLERGIES.filter((a) => allergens.has(a)) };
}
