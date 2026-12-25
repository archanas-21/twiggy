import { ALLERGEN_ALIASES, type Allergen } from '@twiggy/shared';

export interface ParsedMessage {
  raw: string;
  lower: string;
  language: 'en' | 'hi';
  isConfirmation: boolean;
  isRejection: boolean;
  isGreeting: boolean;
  isThanks: boolean;
  budget?: number;
  maxEtaMinutes?: number;
  quantity?: number;
  setQuantity?: number;
  spicy?: 'spicy' | 'mild';
  dietConstraint?: 'veg' | 'jain' | 'vegan' | 'eggetarian';
  extraAllergens: Allergen[];
  cuisine?: string;
  dishKeywords: string[];
  category?: 'Desserts';
  meal?: 'light' | 'lunch' | 'dinner' | 'breakfast';
  wantsCheaper: boolean;
  wantsRecommendation: boolean;
  additive: boolean;
  swap?: { keyword: string; direction: 'mild' | 'spicy' };
  removeKeyword?: string;
  historyQuery: boolean;
  trackQuery: boolean;
  cancelQuery: boolean;
  orderRef?: string;
  restaurantQuery?: string;
  vague: boolean;
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

const CUISINE_PATTERNS: [RegExp, string][] = [
  [/\bsouth[- ]?indian\b/i, 'South Indian'],
  [/\b(indo[- ]?)?chinese\b/i, 'Chinese'],
  [/\bbiryani\b/i, 'Biryani'],
  [/\bstreet ?food\b/i, 'Street Food'],
  [/\bhealthy\b/i, 'Healthy'],
  [/\b(desserts?|sweets?|mithai|meetha)\b/i, 'Desserts'],
  [/\bnorth[- ]?indian\b/i, 'North Indian'],
  [/\bsea ?food\b/i, 'Seafood'],
];

/** Tokens that reliably name a dish on the Twiggy menu (used for keyword extraction). */
const DISH_VOCAB = new Set([
  'paneer', 'biryani', 'chicken', 'mutton', 'egg', 'prawn', 'fish', 'crab', 'dosa', 'idli', 'vada', 'upma',
  'rice', 'noodle', 'manchurian', 'chaat', 'puri', 'bhel', 'pani', 'pav', 'bhaji', 'dabeli', 'kathi', 'roll',
  'salad', 'bowl', 'khichdi', 'sprout', 'brownie', 'jamun', 'gulab', 'rasmalai', 'custard', 'chikki', 'paratha',
  'chole', 'bhature', 'dal', 'makhani', 'kadai', 'butter', 'masala', 'tikka', 'rogan', 'josh', 'thali', 'fried',
  'hakka', 'schezwan', 'kung', 'pao', 'sambar', 'lemon', 'medu', 'mysore', 'chettinad', 'grilled', 'quinoa',
  'millet', 'fruit', 'chocolate', 'hyderabadi', 'dum', 'curry', 'coastal', 'manchow', 'soup', 'spring', 'chilli',
]);

const STEM_MAP: Record<string, string> = {
  prawns: 'prawn',
  noodles: 'noodle',
  eggs: 'egg',
  sprouts: 'sprout',
  biryanis: 'biryani',
  dosas: 'dosa',
  idlis: 'idli',
  vadas: 'vada',
  curries: 'curry',
  paneers: 'paneer',
  parathas: 'paratha',
  salads: 'salad',
  bowls: 'bowl',
  rolls: 'roll',
  thalis: 'thali',
};

function stem(token: string): string {
  return STEM_MAP[token] ?? token;
}

const HINGLISH_MARKERS = new Set([
  'karo', 'kardo', 'chahiye', 'hai', 'hain', 'mujhe', 'mera', 'meri', 'bhejo', 'dikhao', 'kitna', 'kitne',
  'sasta', 'sasti', 'saste', 'mangao', 'mangwao', 'haan', 'nahi', 'nai', 'kuch', 'accha', 'achha', 'thoda',
  'thodi', 'wala', 'wali', 'milega', 'milegi', 'dedo', 'jaldi', 'teekha', 'kam', 'batao', 'kahan', 'kab',
  'kya', 'mein', 'hatao', 'nikal', 'ruko', 'theek', 'thik', 'chal', 'mat', 'bhai', 'yaar', 'pichhli', 'baazi',
  'laao', 'lao', 'karna', 'karni', 'khana', 'peene', 'nashta', 'dopahar', 'raat',
]);

const CONFIRM_PREFIX =
  /^(yes+|yep|yeah|yup|ya|sure|ok(?:ay)?|confirm(?:ed)?|go ahead|place (?:it|the order)|order it|do it|proceed|book it|karo|kar do|order karo|place karo|haan+|ha+|han|theek hai|thik hai|chal(?:o)?|sahi hai|bilkul|theek|thik)\b/i;

const CONFIRM_ALLOWED = new Set([
  'yes', 'yep', 'yeah', 'yup', 'ya', 'sure', 'ok', 'okay', 'confirm', 'confirmed', 'go', 'ahead', 'place', 'it',
  'the', 'order', 'do', 'proceed', 'book', 'please', 'total', 'now', 'and', 'karo', 'kar', 'haan', 'ha', 'han',
  'theek', 'thik', 'hai', 'chal', 'sahi', 'bilkul', 'ji', 'bhai', 'yaar',
]);

const NEGATION_WORDS = /\b(no|not|don'?t|dont|nahi|nai|na|mat|cancel|wait|ruko|change|instead|but)\b/i;

function extractAllergensFromPhrase(phrase: string, out: Set<Allergen>): void {
  const cleaned = phrase.toLowerCase().replace(/[^a-z\s_-]/g, ' ');
  for (const word of cleaned.split(/[\s_-]+/)) {
    if (!word) continue;
    const key = ALLERGEN_ALIASES[word];
    if (key) out.add(key);
  }
  // Multi-word aliases like "tree nut(s)".
  if (/\btree\s*nuts?\b/.test(cleaned)) out.add('tree_nut');
}

export function nameHasToken(name: string, token: string): boolean {
  const t = stem(token.toLowerCase());
  if (t.length <= 2) return new RegExp(`\\b${t}\\b`, 'i').test(name);
  return new RegExp(`\\b${t}s?\\b`, 'i').test(name);
}

export function parseMessage(rawInput: string): ParsedMessage {
  const raw = rawInput.trim();
  const lower = raw.toLowerCase();
  const words = lower.replace(/[^a-z0-9\s₹.-]/g, ' ').split(/\s+/).filter(Boolean);
  const extraAllergens = new Set<Allergen>();

  const language: 'en' | 'hi' = words.some((w) => HINGLISH_MARKERS.has(w)) ? 'hi' : 'en';

  // ── Simple conversation acts ───────────────────────────────────────────
  const stripped = lower.replace(/[!.,?…]+/g, ' ').replace(/\s+/g, ' ').trim();

  // Allergen phrases first so "no peanuts" is never mistaken for a rejection.
  const allergFree = /([a-z]+)[\s-]?free\b/gi;
  for (const m of lower.matchAll(allergFree)) extractAllergensFromPhrase(m[1], extraAllergens);
  const allergicTo = /allergic\s+to\s+([a-z ,and_-]{2,60})/gi;
  for (const m of lower.matchAll(allergicTo)) extractAllergensFromPhrase(m[1].split(/\b(?:and|,|but|please)\b/)[0], extraAllergens);
  const noWithout = /\b(?:no|without|avoid|skip|free of|free from|bina|begair)\s+([a-z ,_-]{2,50})/gi;
  for (const m of lower.matchAll(noWithout)) {
    // Only take up to the next clause boundary so "no peanuts I am vegetarian" stays scoped.
    const clause = m[1].split(/\b(?:and|but|please|i am|i'm|under|below|that|which)\b/)[0];
    extractAllergensFromPhrase(clause, extraAllergens);
  }
  // "nut free" style handled above; also "gluten-free", "dairy free".

  const hasAllergenWords = extraAllergens.size > 0;

  const isRejection =
    !hasAllergenWords &&
    (/^(no+|nope|nah+|nahi+|nai|na|mat karo|don'?t( do it| place it)?|stop|ruko|not now|cancel( it| that| the order)?|cancel karo)[\s!.…]*$/i.test(stripped) ||
      /^(no|nahi|nai|don'?t|mat)\b[^a-z]*(thanks|thank you|order|place|confirm|karo|chahiye)/i.test(stripped) && stripped.length <= 30);

  let isConfirmation = false;
  if (!isRejection && !hasAllergenWords && CONFIRM_PREFIX.test(stripped.replace(/,/g, ' '))) {
    const rest = stripped
      .replace(/,/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
    let idx = 0;
    // Consume the matched prefix tokens.
    const m = CONFIRM_PREFIX.exec(stripped.replace(/,/g, ' '));
    const prefixCount = m ? m[0].trim().split(/\s+/).length : 1;
    idx = prefixCount;
    const remainder = rest.slice(idx);
    const okRemainder = remainder.every((w) => CONFIRM_ALLOWED.has(w) || /^\d+$/.test(w) || w === '₹' || /^₹?\d+$/.test(w));
    const hasNegation = NEGATION_WORDS.test(lower.replace(/^no\s+(thanks?|worries)/i, ''));
    isConfirmation = okRemainder && !hasNegation && stripped.length <= 80;
  }

  const isGreeting =
    /^(hi+|hello+|hey+|namaste|namaskar|hola|yo|good (morning|afternoon|evening|day)|namaste genie|hi genie|hello genie)\b/i.test(stripped) &&
    stripped.replace(/^(hi+|hello+|hey+|namaste|namaskar|hola|yo|good (morning|afternoon|evening|day))\s*/, '').replace(/\b(genie|there|twiggy|bhai|ji)\b/g, '').trim().length <= 12;

  const isThanks = /^(thanks|thank you|thankyou|thx|tysm|dhanyawad|shukriya)\b/i.test(stripped) && stripped.length <= 40;

  // ── Budget ─────────────────────────────────────────────────────────────
  let budget: number | undefined;
  const budgetPatterns = [
    /\b(?:under|below|less than|within|up ?to|upto|max(?:imum)?(?: of)?|budget(?: is| of|:)?|at most|no more than|ke andar|se kam)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})\b/,
    /\b(?:₹|rs\.?|inr)\s*(\d{2,5})\b/,
    /\b(\d{2,5})\s*(?:rupees|rs|inr|rupaye)\b/,
    /\bbudget[^\d]{0,10}(\d{2,5})\b/,
  ];
  for (const re of budgetPatterns) {
    const m = re.exec(lower);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n >= 30 && n <= 100000) {
        budget = n;
        break;
      }
    }
  }

  // ── ETA ────────────────────────────────────────────────────────────────
  let maxEtaMinutes: number | undefined;
  const etaMatch = /\b(\d{1,3})\s*(?:min|mins|minutes)\b/.exec(lower);
  if (etaMatch) {
    const n = Number(etaMatch[1]);
    if (Number.isFinite(n) && n >= 5 && n <= 240) maxEtaMinutes = n;
  } else if (/\b(quick|fast|jaldi|asap|quickly)\b/.test(lower)) {
    maxEtaMinutes = 35;
  }

  // ── Quantity ───────────────────────────────────────────────────────────
  let quantity: number | undefined;
  let setQuantity: number | undefined;
  const makeIt = /\bmake (?:it|them|that)\s+(two|three|four|five|one|\d{1,2})\b/.exec(lower);
  if (makeIt) {
    setQuantity = /^\d+$/.test(makeIt[1]) ? Number(makeIt[1]) : WORD_NUMBERS[makeIt[1]];
  }
  if (setQuantity === undefined) {
    const leading = /^(?:order|get|add|mangao|mangwao|lao|laao|bring|send|give me|i want|i'd like|i would like|kuch)?\s*(?:me\s+)?(\d{1,2})\s+(?!min|mins|minutes|rs|rupees|rupee|inr|%)([a-z])/i.exec(lower);
    if (leading) {
      // Exclude numbers that are part of a budget phrase ("under 300 ...").
      const before = lower.slice(0, leading.index).trim();
      if (!/\b(under|below|within|upto|up to|max|budget|rs|inr|₹)\s*$/i.test(before) && leading[2] !== '₹') {
        const n = Number(leading[1]);
        if (n >= 1 && n <= 30) quantity = n;
      }
    }
    if (quantity === undefined) {
      const forN = /\bfor\s+(two|three|four|five|six|\d{1,2})\b(?:\s*(?:people|persons|of us|log|logon))?/.exec(lower);
      if (forN) {
        const n = /^\d+$/.test(forN[1]) ? Number(forN[1]) : WORD_NUMBERS[forN[1]];
        if (n >= 1 && n <= 20) quantity = n;
      }
    }
  }

  // ── Spice ──────────────────────────────────────────────────────────────
  let spicy: 'spicy' | 'mild' | undefined;
  if (/\b(less spicy|mild(er)?|not (?:so |too )?spicy|kam (?:teekha|spicy)|low spice|no spice|non[- ]?spicy|not spicy)\b/.test(lower)) {
    spicy = 'mild';
  } else if (/\b(spicy|teekha|spice it up|hot)\b/.test(lower) && !/\bhotel\b/.test(lower)) {
    spicy = 'spicy';
  }

  // ── Diet constraints ───────────────────────────────────────────────────
  let dietConstraint: ParsedMessage['dietConstraint'];
  if (/\bjain\b/.test(lower)) dietConstraint = 'jain';
  else if (/\bvegan\b/.test(lower)) dietConstraint = 'vegan';
  else if (/\beggetarian|eggetarian\b/.test(lower)) dietConstraint = 'eggetarian';
  else if (/\b(vegetarian|pure veg|veg only|veg food|i am veg|i'm veg|i am a vegetarian|i'm a vegetarian|sirf veg|only veg)\b/.test(lower)) dietConstraint = 'veg';

  // ── Cuisine ────────────────────────────────────────────────────────────
  let cuisine: string | undefined;
  for (const [re, name] of CUISINE_PATTERNS) {
    if (re.test(lower)) {
      cuisine = name;
      break;
    }
  }

  // ── Categories / meals / recommendations / cheaper ─────────────────────
  const category: 'Desserts' | undefined = /\b(dessert|desserts|sweet|sweets|mithai|meetha)\b/.test(lower) ? 'Desserts' : cuisine === 'Desserts' ? 'Desserts' : undefined;

  let meal: ParsedMessage['meal'];
  if (/\b(light|halka|halki)\b/.test(lower)) meal = 'light';
  else if (/\b(lunch|dopahar)\b/.test(lower)) meal = 'lunch';
  else if (/\b(dinner|raat ka khana|raat)\b/.test(lower)) meal = 'dinner';
  else if (/\b(breakfast|nashta|tiffin)\b/.test(lower)) meal = 'breakfast';
  if (spicy === 'spicy' && /\blight\b/.test(lower)) meal = 'light';

  const wantsCheaper = /\b(cheaper|cheapest|something cheap|cheap option|lower price|sasta|sasti|saste|kam paise|pocket[- ]friendly|budget[- ]friendly)\b/.test(lower);

  const wantsRecommendation = /\b(whatever they recommend|whatever you recommend|recommend(?:ation)?s?|surprise me|anything good|your choice|chef'?s? (?:choice|special|pick)|popular|best dish|kuch accha|kuch bhi|kuch best)\b/.test(lower);

  const additive = /\b(also add|add (?:one )?more|add another|plus a|add too|and one|add karo aur|ek aur)\b/.test(lower) || /^(also|and|plus)\b/.test(stripped);

  // ── Swap / remove ──────────────────────────────────────────────────────
  let swap: ParsedMessage['swap'];
  const swapMatch = /\b(?:swap|replace|change|switch)\s+(?:the\s+|my\s+)?([a-z]+(?:\s+[a-z]+)?)\s+(?:for|with|to)\s+(?:something|anything|a dish|one)?\s*(less spicy|milder|not so spicy|not too spicy|spicier|more spicy|cheaper|something cheaper)?/i.exec(lower);
  if (swapMatch) {
    const keyword = swapMatch[1].trim().split(/\s+/).filter((w) => DISH_VOCAB.has(stem(w)))[0];
    const dirRaw = (swapMatch[2] ?? '').trim();
    swap = {
      keyword: keyword ? stem(keyword) : swapMatch[1].trim().split(/\s+/)[0],
      direction: /spicier|more spicy/.test(dirRaw) ? 'spicy' : 'mild',
    };
  }

  let removeKeyword: string | undefined;
  const removeMatch =
    /\b(?:remove|delete|drop|take out|take off|hatao|hata do|nikal do|mat chahiye)\s+(?:the\s+|my\s+)?([a-z]+(?:\s+[a-z]+)?)/i.exec(lower) ??
    /\b([a-z]+)\s+(?:ko\s+)?(?:hatao|hata do|nikal do)\b/i.exec(lower);
  if (removeMatch) {
    const captured = removeMatch[1].trim().split(/\s+/).filter((w) => !['from', 'please', 'item', 'dish', 'it'].includes(w));
    const vocabWord = captured.find((w) => DISH_VOCAB.has(stem(w)));
    removeKeyword = vocabWord ? stem(vocabWord) : captured[0];
  }

  // ── History / tracking / cancelling ────────────────────────────────────
  const historyQuery = /\b(what|which)\b.*\b(did i|i|have i)\b.*\b(order|ordered|eat|ate|bought)\b/.test(lower) || /\b(last (time|order)|previous order|order history|orders? last|pichh?l[ie] (baar|order))\b/.test(lower);
  const trackQuery = /\b(track|where('?s| is) my (order|food)|order status|status of my order|how long|kitna time|kahan (hai|pahunche)|kab (aayega|milega))\b/.test(lower) || (/\bwhere\b.*\border\b/.test(lower));
  const orderRefMatch = /\b(TWG-[A-Z0-9]{4,8})\b/i.exec(raw);
  const orderRef = orderRefMatch ? orderRefMatch[1].toUpperCase() : undefined;
  const cancelQuery = /\bcancel\b/.test(lower) && !/\bcancel (?:that|it|the last thing)\b/.test(lower) && /\b(order|my order|cancel order|order cancel|cancel karo)\b/.test(lower) && !removeKeyword;

  // ── Restaurant name ("order from Spice House 7") ───────────────────────
  let restaurantQuery: string | undefined;
  const fromMatch = historyQuery ? null : /\b(?:from|at)\s+([a-z0-9][a-z0-9&' .-]{1,48}?)(?=\s*(?:,|\s+(?:whatever|anything|and|please|order|for|under|below|only|the)\b|[.!?]|$))/i.exec(raw);
  if (fromMatch) {
    let candidate = fromMatch[1].trim().replace(/\s+/g, ' ');
    // Drop leading filler words.
    candidate = candidate.replace(/^(?:the|restaurant|place|joint)\s+/i, '');
    if (candidate.length >= 3 && !/^(?:home|office|here|there|now|last|previous|earlier|yesterday|my|that|this)\b/i.test(candidate)) {
      restaurantQuery = candidate;
    }
  }
  // "Spice House 7" — a quoted restaurant name.
  if (!restaurantQuery && !historyQuery) {
    const quoted = /["“']([^"”']{3,48})["”']/.exec(raw);
    if (quoted) restaurantQuery = quoted[1].trim();
  }

  // ── Dish keywords from vocabulary ──────────────────────────────────────
  const cleanWords = lower.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  const dishKeywords: string[] = [];
  for (let i = 0; i < cleanWords.length; i++) {
    const w = cleanWords[i];
    if (['veg'].includes(w)) continue;
    const s = stem(w);
    if (!DISH_VOCAB.has(s)) continue;
    // "biryani" alone is a cuisine + dish; keep as keyword. Avoid picking words that belong to a restaurant name.
    if (restaurantQuery && restaurantQuery.toLowerCase().includes(w)) continue;
    if (swap && swap.keyword === s) continue;
    if (removeKeyword && removeKeyword === s) continue;
    if (!dishKeywords.includes(s)) dishKeywords.push(s);
  }
  // "butter chicken" / "chicken biryani": order matters little; keep tokens.
  // If a category (Desserts) is requested, "sweet" is not a keyword.
  const effectiveKeywords = dishKeywords.filter((k) => !['puri'].includes(k) || /\bpuri\b/.test(lower));

  // ── Vague? ─────────────────────────────────────────────────────────────
  const hasAction =
    effectiveKeywords.length > 0 ||
    Boolean(cuisine || category || meal || budget || maxEtaMinutes || spicy || dietConstraint || restaurantQuery || swap || removeKeyword || setQuantity || wantsCheaper || historyQuery || trackQuery || cancelQuery || isConfirmation || isRejection || isGreeting || isThanks || wantsRecommendation || extraAllergens.size > 0);
  const vague = !hasAction || (stripped.length <= 22 && /^(something|anything|whatever|kuch|anything nice|something nice|something good|surprise)\b/.test(stripped) && effectiveKeywords.length === 0 && !cuisine && !category && !budget && !meal && !dietConstraint && !restaurantQuery);

  return {
    raw,
    lower,
    language,
    isConfirmation,
    isRejection,
    isGreeting,
    isThanks,
    budget,
    maxEtaMinutes,
    quantity,
    setQuantity,
    spicy,
    dietConstraint,
    extraAllergens: [...extraAllergens],
    cuisine,
    dishKeywords: effectiveKeywords,
    category,
    meal,
    wantsCheaper,
    wantsRecommendation,
    additive,
    swap,
    removeKeyword,
    historyQuery: historyQuery && !trackQuery,
    trackQuery,
    cancelQuery,
    orderRef,
    restaurantQuery,
    vague,
  };
}
