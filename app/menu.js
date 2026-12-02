// Fictional demo restaurant "לה פוגטה – טורטיה בר". Names, prices and deals are
// invented for the demo. In production this object is produced from the
// restaurant's site, feed, POS or a photo of the menu, and approved by the owner.
export const RESTAURANT = {
  id: "la-fogata",
  name: "לה פוגטה",
  tagline: "טורטיה בר · מקסיקני ישראלי",
  phone: "03-555-0177",
  whatsapp: "050-555-0177",
  address: "דיזנגוף 120, תל אביב",
  hours: "א'-ה' 11:30–23:00 · ו' 11:30–15:00 · מוצ\"ש 19:30–23:30",
  kosher: "כשר בשרי בהשגחת הרבנות",
  deliveryFee: 15,
  minDelivery: 60, // minimum order for delivery (the business sets it in its dashboard)
  rules: ["אין משלוחים לרמת השרון", "בשישי סוגרים ב-15:00, הזמנה אחרונה ב-14:30"], // things Fogi must know
  freeDeliveryFrom: 150,
  prepMinutes: 20,
  deliveryMinutes: 40,
  marketCommission: 0.27, // typical marketplace commission used in "money saved" stats
};

// Option groups shared by the build-your-own mains.
export const OPTIONS = {
  dough: {
    label: "בצק", min: 1, max: 1, default: "flour",
    items: [
      { id: "flour", name: "טורטיה קמח", price: 0, color: "#f1d39a", alias: ["קמח", "רגילה", "לבנה", "טורטיה רגילה"] },
      { id: "whole", name: "קמח מלא", price: 0, color: "#c79a5b", alias: ["מלאה", "קמח מלא", "חומה"] },
      { id: "spinach", name: "תרד", price: 2, color: "#8dbb5e", alias: ["תרד", "ירוקה"] },
      { id: "gf", name: "ללא גלוטן", price: 4, color: "#eadcb4", alias: ["ללא גלוטן", "בלי גלוטן", "גלוטן"] },
    ],
  },
  protein: {
    label: "בשר / חלבון", min: 1, max: 2, extraPrice: 12,
    items: [
      { id: "chicken", name: "עוף צלוי", price: 0, color: "#c98a4b", alias: ["עוף", "חזה עוף", "chicken", "курица"] },
      { id: "pargit", name: "פרגית חריפה", price: 3, color: "#b5522e", alias: ["פרגית", "פרגיות", "pargit"] },
      { id: "entrecote", name: "אנטריקוט", price: 8, color: "#7a3b2a", alias: ["אנטריקוט", "סטייק", "בקר", "בשר בקר", "steak", "beef"] },
      { id: "ground", name: "בשר טחון מתובל", price: 0, color: "#8c4a32", alias: ["טחון", "בשר טחון", "קציצות"] },
      { id: "schnitzel", name: "שניצל", price: 4, color: "#d7a24a", alias: ["שניצל", "שניצלים", "schnitzel"] },
      { id: "veggie", name: "טופו ופטריות", price: 0, color: "#c7b07a", alias: ["טופו", "צמחוני", "טבעוני", "פטריות", "vegan", "veggie", "tofu"] },
    ],
  },
  rice: {
    label: "אורז", min: 0, max: 1,
    items: [
      { id: "mex-rice", name: "אורז מקסיקני", price: 0, color: "#e0913a", alias: ["אורז מקסיקני", "אורז אדום"] },
      { id: "white-rice", name: "אורז לבן", price: 0, color: "#f3ead6", alias: ["אורז לבן"] },
    ],
  },
  beans: {
    label: "שעועית", min: 0, max: 1,
    items: [
      { id: "black-beans", name: "שעועית שחורה", price: 0, color: "#2d2420", alias: ["שעועית שחורה", "שעועית"] },
      { id: "red-beans", name: "שעועית אדומה", price: 0, color: "#8e2f25", alias: ["שעועית אדומה"] },
    ],
  },
  toppings: {
    label: "ירקות", min: 0, max: 8,
    items: [
      { id: "lettuce", name: "חסה", price: 0, color: "#8cc152", alias: ["חסה"] },
      { id: "tomato", name: "עגבנייה", price: 0, color: "#e8442e", alias: ["עגבנייה", "עגבניה", "עגבניות"] },
      { id: "onion", name: "בצל סגול", price: 0, color: "#a04c8c", alias: ["בצל", "בצל סגול"] },
      { id: "corn", name: "תירס", price: 0, color: "#f5c518", alias: ["תירס"] },
      { id: "peppers", name: "פלפלים צלויים", price: 0, color: "#e2702d", alias: ["פלפלים", "פלפל", "פלפלים צלויים"] },
      { id: "cabbage", name: "כרוב סגול", price: 0, color: "#7d4a9e", alias: ["כרוב"] },
      { id: "cilantro", name: "כוסברה", price: 0, color: "#3f9b4a", alias: ["כוסברה"] },
      { id: "jalapeno", name: "חלפיניו", price: 0, color: "#4e8f2c", alias: ["חלפיניו", "חלפניו", "jalapeno"] },
    ],
  },
  premium: {
    label: "תוספות פרימיום", min: 0, max: 4,
    items: [
      { id: "guac", name: "גוואקמולה", price: 7, color: "#6fae3a", alias: ["גוואקמולה", "גואקמולה", "אבוקדו", "guacamole"] },
      { id: "cheddar", name: "צ'דר", price: 5, color: "#f2a81d", alias: ["צ'דר", "צדר", "גבינה", "cheese"] },
      { id: "sour", name: "שמנת חמוצה", price: 4, color: "#f8f4ea", alias: ["שמנת", "שמנת חמוצה"] },
      { id: "egg", name: "ביצת עין", price: 5, color: "#fbd34d", alias: ["ביצה", "ביצת עין"] },
    ],
  },
  sauces: {
    label: "רטבים", min: 0, max: 3, freeCount: 2, extraPrice: 2,
    items: [
      { id: "chipotle", name: "צ'יפוטלה", price: 0, color: "#c0582a", alias: ["צ'יפוטלה", "ציפוטלה", "chipotle"] },
      { id: "garlic", name: "שום-לימון", price: 0, color: "#efe6c8", alias: ["שום", "רוטב שום", "איולי"] },
      { id: "salsa", name: "סלסה רוחה", price: 0, color: "#d63a2b", alias: ["סלסה", "סלסה אדומה"] },
      { id: "verde", name: "ירוקה חריפה", price: 0, color: "#4f9a3b", alias: ["ירוקה", "סחוג", "רוטב ירוק"] },
      { id: "bbq", name: "ברביקיו", price: 0, color: "#6b2e1c", alias: ["ברביקיו", "bbq"] },
    ],
  },
  spice: {
    label: "חריפות", min: 1, max: 1, default: "medium",
    items: [
      { id: "mild", name: "עדין", price: 0, color: "#f5d76e", alias: ["עדין", "לא חריף", "בלי חריף"] },
      { id: "medium", name: "בינוני", price: 0, color: "#f29d38", alias: ["בינוני"] },
      { id: "hot", name: "חריף", price: 0, color: "#e3342f", alias: ["חריף", "חריף מאוד", "הכי חריף", "spicy", "hot"] },
    ],
  },
  size: {
    label: "גודל", min: 1, max: 1, default: "regular",
    items: [
      { id: "regular", name: "רגיל", price: 0, alias: ["רגיל", "רגילה"] },
      { id: "xl", name: "ענק", price: 9, alias: ["ענק", "ענקית", "גדול", "גדולה", "xl"] },
    ],
  },
};

// kind: main | side | drink | dessert | kids
// groups: which option groups the item takes; defaults pre-select a sensible build.
export const ITEMS = [
  { id: "tortilla", kind: "main", name: "טורטיה", desc: "טורטיה חמה מגולגלת, בונים בדיוק כמו שאוהבים", price: 46, art: "wrap", groups: ["size", "dough", "protein", "rice", "beans", "toppings", "premium", "sauces", "spice"], defaults: { dough: ["flour"], protein: ["chicken"], rice: ["mex-rice"], beans: ["black-beans"], toppings: ["lettuce", "tomato", "onion", "corn"], sauces: ["chipotle"], spice: ["medium"], size: ["regular"] }, alias: ["טורטיה", "טורטיות", "בוריטו", "בוריטוס", "ראפ", "wrap", "burrito", "тортилья", "буррито"], popular: true },
  { id: "bowl", kind: "main", name: "קערת בוריטו", desc: "כל מה שבטורטיה, בקערה, בלי הטורטיה", price: 48, art: "bowl", groups: ["protein", "rice", "beans", "toppings", "premium", "sauces", "spice"], defaults: { protein: ["chicken"], rice: ["mex-rice"], beans: ["black-beans"], toppings: ["lettuce", "tomato", "corn"], sauces: ["chipotle"], spice: ["medium"] }, alias: ["קערה", "קערות", "קערת בוריטו", "באול", "bowl", "салат"] },
  { id: "tacos", kind: "main", name: "שלישיית טאקו", desc: "3 טאקו פריכים עם בשר לבחירה, סלסה וכוסברה", price: 44, art: "tacos", groups: ["protein", "toppings", "premium", "sauces", "spice"], defaults: { protein: ["ground"], toppings: ["lettuce", "tomato", "cilantro"], sauces: ["salsa"], spice: ["medium"] }, alias: ["טאקו", "טאקוס", "tacos", "тако"] },
  { id: "quesadilla", kind: "main", name: "קסדייה", desc: "טורטיה צלויה ממולאת צ'דר נמס ובשר לבחירה", price: 44, art: "quesadilla", groups: ["dough", "protein", "toppings", "premium", "sauces", "spice"], defaults: { protein: ["chicken"], toppings: ["peppers", "onion"], premium: ["cheddar"], sauces: ["salsa"], spice: ["mild"] }, alias: ["קסדייה", "קסדיה", "קסדיות", "quesadilla"] },
  { id: "nachos-grande", kind: "side", name: "נאצ'וס גראנדה", desc: "נאצ'וס, צ'דר נמס, שעועית, חלפיניו, גוואקמולה ושמנת", price: 49, art: "nachos", share: 4, alias: ["נאצ'וס גראנדה", "נאצוס גראנדה", "נאצ'וס גדול", "גראנדה"] },
  { id: "nachos", kind: "side", name: "נאצ'וס וגוואקמולה", desc: "צ'יפס תירס פריך עם גוואקמולה וסלסה", price: 32, art: "nachos", share: 2, alias: ["נאצ'וס", "נאצוס", "nachos"] },
  { id: "fries", kind: "side", name: "צ'יפס", desc: "צ'יפס פריך עם תיבול מקסיקני", price: 18, art: "fries", share: 1, alias: ["צ'יפס", "ציפס", "fries", "картошка"] },
  { id: "sweet-fries", kind: "side", name: "צ'יפס בטטה", desc: "בטטה פריכה עם צ'יפוטלה מיונז", price: 22, art: "fries", tint: "#e07b39", share: 1, alias: ["בטטה", "צ'יפס בטטה"] },
  { id: "corn", kind: "side", name: "אלוטה – תירס על האש", desc: "קלח תירס צלוי עם מיונז, צ'ילי וליים", price: 16, art: "corn", share: 1, alias: ["אלוטה", "קלח", "תירס על האש", "קלח תירס"] },
  { id: "onion-rings", kind: "side", name: "טבעות בצל", desc: "טבעות בצל פריכות בבלילת בירה, עם רוטב צ'יפוטלה", price: 24, art: "fries", share: 2, alias: ["טבעות בצל", "טבעות", "אוניון רינגס", "onion rings"] },
  { id: "potato-balls", kind: "side", name: "כדורי פירה", desc: "כדורי פירה מטוגנים, פריכים בחוץ ורכים בפנים", price: 22, art: "fries", share: 2, alias: ["כדורי פירה", "כדורי תפוחי אדמה", "פירה", "קרוקט", "קרוקטים"] },
  { id: "empanadas", kind: "side", name: "אמפנדס", desc: "3 מאפי אמפנדס ממולאים בשר מתובל", price: 32, art: "fries", share: 2, alias: ["אמפנדס", "אמפנדה", "אמפנדות", "אמפנאדס", "empanadas"] },
  { id: "poppers", kind: "side", name: "ג'לפניו פופרס", desc: "חלפיניו ממולא גבינה, מטוגן ופריך", price: 26, art: "fries", share: 2, alias: ["פופרס", "ג'לפניו פופרס", "חלפיניו פופרס", "poppers"] },
  { id: "cola", kind: "drink", name: "קוקה קולה", desc: "פחית 330 מ\"ל", price: 12, art: "can", tint: "#d62d20", alias: ["קולה", "קוקה קולה", "קוקה", "coke", "cola", "кола"] },
  { id: "cola-zero", kind: "drink", name: "קולה זירו", desc: "פחית 330 מ\"ל", price: 12, art: "can", tint: "#1f1f1f", alias: ["זירו", "קולה זירו", "זירו קולה", "דיאט", "קולה דיאט", "zero"] },
  { id: "sprite", kind: "drink", name: "ספרייט", desc: "פחית 330 מ\"ל", price: 12, art: "can", tint: "#2fa84f", alias: ["ספרייט", "sprite"] },
  { id: "water", kind: "drink", name: "מים מינרליים", desc: "בקבוק 500 מ\"ל", price: 9, art: "bottle", tint: "#8ecae6", alias: ["מים", "מים מינרליים", "water", "вода"] },
  { id: "lemonade", kind: "drink", name: "לימונענע ביתי", desc: "לימונדה עם נענע, 400 מ\"ל", price: 16, art: "cup", tint: "#e9e46a", alias: ["לימונענע", "לימונדה", "לימונענה", "lemonade"] },
  { id: "horchata", kind: "drink", name: "אורצ'טה", desc: "משקה אורז וקינמון קר", price: 18, art: "cup", tint: "#f1e4c9", alias: ["אורצ'טה", "הורצ'טה", "אורצטה"] },
  { id: "corona", kind: "drink", name: "קורונה", desc: "בירה, 355 מ\"ל (מגיל 18)", price: 24, art: "bottle", tint: "#f2c14e", alias: ["קורונה", "בירה", "beer", "пиво"] },
  { id: "oj", kind: "drink", name: "מיץ תפוזים סחוט", desc: "סחוט טרי, 330 מ\"ל", price: 15, art: "cup", tint: "#f7a21b", alias: ["מיץ תפוזים", "תפוזים", "מיץ", "סחוט"] },
  { id: "icetea", kind: "drink", name: "אייס טי", desc: "תה קר עם לימון", price: 12, art: "cup", tint: "#9c4a1a", alias: ["אייס טי", "תה קר", "ice tea", "אייסטי"] },
  { id: "churros", kind: "dessert", name: "צ'ורוס ושוקולד", desc: "5 צ'ורוס חמים עם רוטב שוקולד", price: 26, art: "churros", alias: ["צ'ורוס", "צורוס", "churros"] },
  { id: "tres", kind: "dessert", name: "טרס לצ'ס", desc: "עוגת שלושה חלבים (פרווה)", price: 28, art: "cake", alias: ["טרס לצ'ס", "עוגה", "טרס"] },
  { id: "kids", kind: "kids", name: "טורטיה ילדים", desc: "שניצל, צ'יפס ופטל – מנה + שתייה", price: 42, art: "wrap", kidsMeal: true, defaults: { protein: ["schnitzel"], toppings: ["lettuce", "corn"] }, alias: ["מנת ילדים", "מנות ילדים", "מנה לילד", "טורטיה ילדים", "טורטיית ילדים", "לילד", "לילדה", "kids"] },
];

// Deals: the optimizer picks the cheapest combination for the cart.
// need: counts per kind ("main", "side", "drink", "dessert"); sideIds restricts which sides count.
export const DEALS = [
  { id: "family", name: "ארוחה משפחתית", desc: "4 עיקריות + נאצ'וס גראנדה + 2 צ'יפס + 4 שתיות", price: 259, need: { main: 4, drink: 4 }, sides: [["nachos-grande", 1], ["fries", 2]] },
  { id: "couple", name: "ארוחה זוגית", desc: "2 עיקריות + נאצ'וס וגוואקמולה + 2 שתיות", price: 139, need: { main: 2, drink: 2 }, sides: [["nachos", 1]] },
  { id: "meal", name: "ארוחה אישית", desc: "עיקרית + צ'יפס + שתייה", price: 64, need: { main: 1, drink: 1 }, sides: [["fries", 1]] },
  { id: "lunch", name: "מבצע צהריים", desc: "עיקרית + שתייה, א'-ה' 12:00–16:00", price: 49, need: { main: 1, drink: 1 }, sides: [], lunchOnly: true },
  { id: "dessert", name: "קינוח במחיר מיוחד", desc: "קינוח ב-15 ₪ ליד כל ארוחה", price: 15, need: { dessert: 1 }, requiresDeal: true },
];

export const CATEGORIES = [
  { kind: "main", name: "עיקריות", icon: "🌯" },
  { kind: "side", name: "לנשנש", icon: "🌽" },
  { kind: "drink", name: "שתייה", icon: "🥤" },
  { kind: "dessert", name: "קינוחים", icon: "🍫" },
  { kind: "kids", name: "ילדים", icon: "🧒" },
];

export const itemById = (id) => ITEMS.find((i) => i.id === id);
export const optionById = (group, id) => OPTIONS[group]?.items.find((o) => o.id === id);
