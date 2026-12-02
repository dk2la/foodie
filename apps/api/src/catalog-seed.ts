import type { CatalogRecipeSeed } from "./catalog.js";

/**
 * A few hand-written Catalog Recipes so the Catalog has something to show before the generated
 * catalog (ADR 0009) lands. Languages left out show in English.
 */
export const CATALOG_SEED: CatalogRecipeSeed[] = [
  {
    id: "c47a1000-0000-4000-8000-000000000001",
    recipe: {
      title: "Shakshuka",
      description: "Eggs gently poached in a spiced tomato and onion sauce.",
      servings: 2,
      prepMinutes: 10,
      cookMinutes: 20,
      difficulty: "easy",
      cuisine: "Middle Eastern",
      tags: ["breakfast", "vegetarian"],
      ingredientGroups: [
        {
          ingredients: [
            {
              key: "oil",
              name: "Olive oil",
              fdcId: 171413,
              quantity: { amount: 2, unit: "tbsp" },
            },
            {
              key: "onion",
              name: "Onion",
              fdcId: 170000,
              quantity: { amount: 1, unit: "pcs" },
              note: "finely chopped",
            },
            {
              key: "garlic",
              name: "Garlic",
              fdcId: 1104647,
              quantity: { amount: 6, unit: "g" },
              note: "crushed",
            },
            {
              key: "cumin",
              name: "Ground cumin",
              fdcId: 170923,
              quantity: { amount: 1, unit: "tsp" },
            },
            {
              key: "tomatoes",
              name: "Tomatoes",
              fdcId: 170457,
              quantity: { amount: 500, unit: "g" },
              note: "chopped",
            },
            { key: "eggs", name: "Eggs", fdcId: 748967, quantity: { amount: 4, unit: "pcs" } },
            { key: "salt", name: "Salt", fdcId: 173468, note: "to taste" },
          ],
        },
      ],
      steps: [
        {
          text: "Warm the oil in a frying pan and cook the onion until soft.",
          timerSeconds: 300,
          ingredientKeys: ["oil", "onion"],
        },
        {
          text: "Add the garlic and cumin and stir for a minute.",
          timerSeconds: 60,
          ingredientKeys: ["garlic", "cumin"],
        },
        {
          text: "Add the tomatoes, season with salt and simmer until thick.",
          timerSeconds: 600,
          ingredientKeys: ["tomatoes", "salt"],
        },
        {
          text: "Make four wells, crack in the eggs, cover and cook until the whites set.",
          timerSeconds: 360,
          ingredientKeys: ["eggs"],
        },
      ],
    },
    translations: {
      ru: {
        title: "Шакшука",
        description: "Яйца, томлённые в пряном соусе из помидоров и лука.",
        ingredients: {
          oil: { name: "Оливковое масло" },
          onion: { name: "Лук", note: "мелко нарезать" },
          garlic: { name: "Чеснок", note: "раздавить" },
          cumin: { name: "Молотый кумин" },
          tomatoes: { name: "Помидоры", note: "нарезать" },
          eggs: { name: "Яйца" },
          salt: { name: "Соль", note: "по вкусу" },
        },
        steps: [
          "Разогрейте масло на сковороде и обжарьте лук до мягкости.",
          "Добавьте чеснок и кумин и помешивайте минуту.",
          "Добавьте помидоры, посолите и тушите, пока соус не загустеет.",
          "Сделайте четыре углубления, разбейте в них яйца, накройте и готовьте, пока белки не схватятся.",
        ],
      },
      es: {
        title: "Shakshuka",
        description: "Huevos escalfados en una salsa especiada de tomate y cebolla.",
        ingredients: {
          oil: { name: "Aceite de oliva" },
          onion: { name: "Cebolla", note: "picada fina" },
          garlic: { name: "Ajo", note: "machacado" },
          cumin: { name: "Comino molido" },
          tomatoes: { name: "Tomates", note: "picados" },
          eggs: { name: "Huevos" },
          salt: { name: "Sal", note: "al gusto" },
        },
        steps: [
          "Calienta el aceite en una sartén y sofríe la cebolla hasta que esté blanda.",
          "Añade el ajo y el comino y remueve durante un minuto.",
          "Añade los tomates, sala y cuece a fuego lento hasta que espese.",
          "Haz cuatro huecos, casca los huevos, tapa y cocina hasta que cuajen las claras.",
        ],
      },
      de: {
        title: "Shakshuka",
        description: "In würziger Tomaten-Zwiebel-Soße pochierte Eier.",
        ingredients: {
          oil: { name: "Olivenöl" },
          onion: { name: "Zwiebel", note: "fein gehackt" },
          garlic: { name: "Knoblauch", note: "zerdrückt" },
          cumin: { name: "Gemahlener Kreuzkümmel" },
          tomatoes: { name: "Tomaten", note: "gehackt" },
          eggs: { name: "Eier" },
          salt: { name: "Salz", note: "nach Geschmack" },
        },
        steps: [
          "Das Öl in einer Pfanne erhitzen und die Zwiebel weich dünsten.",
          "Knoblauch und Kreuzkümmel zugeben und eine Minute rühren.",
          "Tomaten zugeben, salzen und köcheln lassen, bis die Soße eindickt.",
          "Vier Mulden formen, die Eier hineinschlagen, zudecken und garen, bis das Eiweiß fest ist.",
        ],
      },
    },
  },
  {
    id: "c47a1000-0000-4000-8000-000000000002",
    recipe: {
      title: "Overnight oats with banana",
      description: "No-cook oats soaked in milk overnight, ready for breakfast.",
      servings: 1,
      prepMinutes: 5,
      totalMinutes: 485,
      difficulty: "easy",
      tags: ["breakfast", "vegetarian", "make-ahead"],
      ingredientGroups: [
        {
          ingredients: [
            {
              key: "oats",
              name: "Rolled oats",
              fdcId: 2346396,
              quantity: { amount: 50, unit: "g" },
            },
            { key: "milk", name: "Milk", fdcId: 746782, quantity: { amount: 150, unit: "ml" } },
            {
              key: "cinnamon",
              name: "Cinnamon",
              fdcId: 171320,
              quantity: { amount: 0.5, unit: "tsp" },
            },
          ],
        },
        {
          name: "To serve",
          ingredients: [
            {
              key: "banana",
              name: "Banana",
              fdcId: 173944,
              quantity: { amount: 1, unit: "pcs" },
              note: "sliced",
            },
            { key: "honey", name: "Honey", fdcId: 169640, quantity: { amount: 1, unit: "tsp" } },
          ],
        },
      ],
      steps: [
        {
          text: "Mix the oats, milk and cinnamon in a jar.",
          ingredientKeys: ["oats", "milk", "cinnamon"],
        },
        { text: "Cover and leave in the fridge overnight.", timerSeconds: 8 * 60 * 60 },
        {
          text: "Top with banana and honey before serving.",
          ingredientKeys: ["banana", "honey"],
        },
      ],
    },
    translations: {
      ru: {
        title: "Ленивая овсянка с бананом",
        description: "Овсянка без варки: замочите в молоке на ночь, и завтрак готов.",
        groupNames: [null, "Для подачи"],
        ingredients: {
          oats: { name: "Овсяные хлопья" },
          milk: { name: "Молоко" },
          cinnamon: { name: "Корица" },
          banana: { name: "Банан", note: "нарезать" },
          honey: { name: "Мёд" },
        },
        steps: [
          "Смешайте хлопья, молоко и корицу в банке.",
          "Накройте и оставьте в холодильнике на ночь.",
          "Перед подачей выложите сверху банан и полейте мёдом.",
        ],
      },
      es: {
        title: "Avena nocturna con plátano",
        description: "Avena sin cocción remojada en leche toda la noche, lista para el desayuno.",
        groupNames: [null, "Para servir"],
        ingredients: {
          oats: { name: "Copos de avena" },
          milk: { name: "Leche" },
          cinnamon: { name: "Canela" },
          banana: { name: "Plátano", note: "en rodajas" },
          honey: { name: "Miel" },
        },
        steps: [
          "Mezcla la avena, la leche y la canela en un frasco.",
          "Tapa y deja en la nevera toda la noche.",
          "Cubre con plátano y miel antes de servir.",
        ],
      },
      de: {
        title: "Overnight Oats mit Banane",
        description: "Haferflocken ohne Kochen, über Nacht in Milch eingeweicht.",
        groupNames: [null, "Zum Servieren"],
        ingredients: {
          oats: { name: "Haferflocken" },
          milk: { name: "Milch" },
          cinnamon: { name: "Zimt" },
          banana: { name: "Banane", note: "in Scheiben" },
          honey: { name: "Honig" },
        },
        steps: [
          "Haferflocken, Milch und Zimt in einem Glas verrühren.",
          "Abdecken und über Nacht in den Kühlschrank stellen.",
          "Vor dem Servieren mit Banane und Honig belegen.",
        ],
      },
    },
  },
  {
    id: "c47a1000-0000-4000-8000-000000000003",
    recipe: {
      title: "Red lentil soup",
      description:
        "A thick, warming soup of red lentils, carrot and cumin with a squeeze of lemon.",
      servings: 4,
      prepMinutes: 10,
      cookMinutes: 30,
      difficulty: "easy",
      cuisine: "Turkish",
      tags: ["soup", "vegan"],
      ingredientGroups: [
        {
          name: "Soup",
          ingredients: [
            { key: "oil", name: "Olive oil", fdcId: 171413, quantity: { amount: 2, unit: "tbsp" } },
            {
              key: "onion",
              name: "Onion",
              fdcId: 170000,
              quantity: { amount: 1, unit: "pcs" },
              note: "chopped",
            },
            {
              key: "carrot",
              name: "Carrot",
              fdcId: 170393,
              quantity: { amount: 1, unit: "pcs" },
              note: "grated",
            },
            {
              key: "cumin",
              name: "Ground cumin",
              fdcId: 170923,
              quantity: { amount: 2, unit: "tsp" },
            },
            {
              key: "lentils",
              name: "Red lentils",
              fdcId: 174284,
              quantity: { amount: 250, unit: "g" },
              note: "rinsed",
            },
            { key: "water", name: "Water", quantity: { amount: 1.2, unit: "l" } },
            { key: "salt", name: "Salt", fdcId: 173468, note: "to taste" },
          ],
        },
        {
          name: "To serve",
          ingredients: [
            {
              key: "lemon",
              name: "Lemon juice",
              fdcId: 167747,
              quantity: { amount: 2, unit: "tbsp" },
            },
          ],
        },
      ],
      steps: [
        {
          text: "Cook the onion and carrot in the oil until soft.",
          timerSeconds: 480,
          ingredientKeys: ["oil", "onion", "carrot"],
        },
        {
          text: "Stir in the cumin, then add the lentils and water.",
          ingredientKeys: ["cumin", "lentils", "water"],
        },
        {
          text: "Simmer until the lentils fall apart, then blend until smooth and season with salt.",
          timerSeconds: 1200,
          ingredientKeys: ["salt"],
        },
        { text: "Serve with lemon juice.", ingredientKeys: ["lemon"] },
      ],
    },
    translations: {
      ru: {
        title: "Суп из красной чечевицы",
        description:
          "Густой согревающий суп из красной чечевицы, моркови и кумина с лимонным соком.",
        groupNames: ["Суп", "Для подачи"],
        ingredients: {
          oil: { name: "Оливковое масло" },
          onion: { name: "Лук", note: "нарезать" },
          carrot: { name: "Морковь", note: "натереть" },
          cumin: { name: "Молотый кумин" },
          lentils: { name: "Красная чечевица", note: "промыть" },
          water: { name: "Вода" },
          salt: { name: "Соль", note: "по вкусу" },
          lemon: { name: "Лимонный сок" },
        },
        steps: [
          "Обжарьте лук и морковь на масле до мягкости.",
          "Добавьте кумин, затем чечевицу и воду.",
          "Варите, пока чечевица не разварится, затем пюрируйте блендером и посолите.",
          "Подавайте с лимонным соком.",
        ],
      },
      es: {
        title: "Sopa de lentejas rojas",
        description:
          "Una sopa espesa de lentejas rojas, zanahoria y comino con un chorrito de limón.",
        groupNames: ["Sopa", "Para servir"],
        ingredients: {
          oil: { name: "Aceite de oliva" },
          onion: { name: "Cebolla", note: "picada" },
          carrot: { name: "Zanahoria", note: "rallada" },
          cumin: { name: "Comino molido" },
          lentils: { name: "Lentejas rojas", note: "enjuagadas" },
          water: { name: "Agua" },
          salt: { name: "Sal", note: "al gusto" },
          lemon: { name: "Zumo de limón" },
        },
        steps: [
          "Sofríe la cebolla y la zanahoria en el aceite hasta que estén blandas.",
          "Añade el comino y luego las lentejas y el agua.",
          "Cuece hasta que las lentejas se deshagan, tritura y sala.",
          "Sirve con zumo de limón.",
        ],
      },
      de: {
        title: "Rote Linsensuppe",
        description:
          "Eine dicke, wärmende Suppe aus roten Linsen, Karotte und Kreuzkümmel mit Zitrone.",
        groupNames: ["Suppe", "Zum Servieren"],
        ingredients: {
          oil: { name: "Olivenöl" },
          onion: { name: "Zwiebel", note: "gehackt" },
          carrot: { name: "Karotte", note: "gerieben" },
          cumin: { name: "Gemahlener Kreuzkümmel" },
          lentils: { name: "Rote Linsen", note: "abgespült" },
          water: { name: "Wasser" },
          salt: { name: "Salz", note: "nach Geschmack" },
          lemon: { name: "Zitronensaft" },
        },
        steps: [
          "Zwiebel und Karotte im Öl weich dünsten.",
          "Kreuzkümmel einrühren, dann Linsen und Wasser zugeben.",
          "Köcheln, bis die Linsen zerfallen, dann pürieren und salzen.",
          "Mit Zitronensaft servieren.",
        ],
      },
    },
  },
  {
    id: "c47a1000-0000-4000-8000-000000000004",
    recipe: {
      title: "Avocado toast",
      description: "Crushed avocado with lemon and black pepper on toasted wholemeal bread.",
      servings: 1,
      prepMinutes: 5,
      difficulty: "easy",
      tags: ["breakfast", "vegan", "quick"],
      ingredientGroups: [
        {
          ingredients: [
            {
              key: "bread",
              name: "Wholemeal bread",
              fdcId: 172688,
              quantity: { amount: 2, unit: "pcs" },
              note: "slices",
            },
            {
              key: "avocado",
              name: "Avocado",
              fdcId: 171705,
              quantity: { amount: 1, unit: "pcs" },
            },
            {
              key: "lemon",
              name: "Lemon juice",
              fdcId: 167747,
              quantity: { amount: 1, unit: "tsp" },
            },
            { key: "salt", name: "Salt", fdcId: 173468, note: "to taste" },
            { key: "pepper", name: "Black pepper", fdcId: 170931, note: "to taste" },
          ],
        },
      ],
      steps: [
        { text: "Toast the bread.", ingredientKeys: ["bread"] },
        {
          text: "Crush the avocado with the lemon juice, salt and pepper and spread it on the toast.",
          ingredientKeys: ["avocado", "lemon", "salt", "pepper"],
        },
      ],
    },
    translations: {
      ru: {
        title: "Тост с авокадо",
        description:
          "Размятый авокадо с лимоном и чёрным перцем на поджаренном цельнозерновом хлебе.",
        ingredients: {
          bread: { name: "Цельнозерновой хлеб", note: "ломтики" },
          avocado: { name: "Авокадо" },
          lemon: { name: "Лимонный сок" },
          salt: { name: "Соль", note: "по вкусу" },
          pepper: { name: "Чёрный перец", note: "по вкусу" },
        },
        steps: [
          "Поджарьте хлеб.",
          "Разомните авокадо с лимонным соком, солью и перцем и намажьте на тосты.",
        ],
      },
      es: {
        title: "Tostada de aguacate",
        description: "Aguacate machacado con limón y pimienta negra sobre pan integral tostado.",
        ingredients: {
          bread: { name: "Pan integral", note: "rebanadas" },
          avocado: { name: "Aguacate" },
          lemon: { name: "Zumo de limón" },
          salt: { name: "Sal", note: "al gusto" },
          pepper: { name: "Pimienta negra", note: "al gusto" },
        },
        steps: [
          "Tuesta el pan.",
          "Machaca el aguacate con el zumo de limón, la sal y la pimienta y úntalo en las tostadas.",
        ],
      },
      de: {
        title: "Avocado-Toast",
        description:
          "Zerdrückte Avocado mit Zitrone und schwarzem Pfeffer auf geröstetem Vollkornbrot.",
        ingredients: {
          bread: { name: "Vollkornbrot", note: "Scheiben" },
          avocado: { name: "Avocado" },
          lemon: { name: "Zitronensaft" },
          salt: { name: "Salz", note: "nach Geschmack" },
          pepper: { name: "Schwarzer Pfeffer", note: "nach Geschmack" },
        },
        steps: [
          "Das Brot toasten.",
          "Die Avocado mit Zitronensaft, Salz und Pfeffer zerdrücken und auf den Toast streichen.",
        ],
      },
    },
  },
];
