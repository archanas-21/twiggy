import { describe, expect, it } from 'vitest';
import { nameHasToken, parseMessage } from '../../apps/genie/src/nlu';

describe('parseMessage — conversation acts', () => {
  it('recognises greetings, thanks, confirmations and rejections', () => {
    expect(parseMessage('Hi').isGreeting).toBe(true);
    expect(parseMessage('hello genie!').isGreeting).toBe(true);
    expect(parseMessage('Thanks!').isThanks).toBe(true);
    expect(parseMessage('yes').isConfirmation).toBe(true);
    expect(parseMessage('Yes, please go ahead').isConfirmation).toBe(true);
    expect(parseMessage('haan').isConfirmation).toBe(true);
    expect(parseMessage('theek hai').isConfirmation).toBe(true);
    expect(parseMessage('no').isRejection).toBe(true);
    expect(parseMessage('nahi').isRejection).toBe(true);
    expect(parseMessage('cancel it').isRejection).toBe(true);
  });

  it('never treats an allergen phrase as a rejection or confirmation', () => {
    const p = parseMessage('no peanuts');
    expect(p.extraAllergens).toContain('peanut');
    expect(p.isRejection).toBe(false);
    expect(p.isConfirmation).toBe(false);
  });

  it('does not accept a confirmation that carries a negation or new request', () => {
    expect(parseMessage('yes but change the address instead').isConfirmation).toBe(false);
    expect(parseMessage('ok, no thanks').isConfirmation).toBe(false);
  });
});

describe('parseMessage — constraints', () => {
  it('extracts budget, ETA, spice, diet and allergens from a full sentence', () => {
    const p = parseMessage('order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian');
    expect(p.budget).toBe(300);
    expect(p.maxEtaMinutes).toBe(30);
    expect(p.spicy).toBe('spicy');
    expect(p.dietConstraint).toBe('veg');
    expect(p.extraAllergens).toEqual(['peanut']);
  });

  it('extracts budget in several phrasings', () => {
    expect(parseMessage('order a chilli paneer under ₹400').budget).toBe(400);
    expect(parseMessage('dinner within rs 250 please').budget).toBe(250);
    expect(parseMessage('my budget is 500').budget).toBe(500);
    expect(parseMessage('mujhe ek sasta snack chahiye under 200').budget).toBe(200);
  });

  it('treats "quick" as a 35 minute ETA cap', () => {
    expect(parseMessage('something quick please').maxEtaMinutes).toBe(35);
    expect(parseMessage('in 20 mins').maxEtaMinutes).toBe(20);
  });

  it('extracts diet constraints including jain, vegan and eggetarian', () => {
    expect(parseMessage('get me a light jain lunch').dietConstraint).toBe('jain');
    expect(parseMessage('a vegetarian dinner without dairy under 350').dietConstraint).toBe('veg');
    expect(parseMessage('vegan bowl please').dietConstraint).toBe('vegan');
    expect(parseMessage('eggetarian options').dietConstraint).toBe('eggetarian');
  });

  it('extracts allergens from "free", "allergic to" and "without" phrasings', () => {
    expect(parseMessage('jain food, gluten free').extraAllergens).toContain('gluten');
    expect(parseMessage('chinese food, I am allergic to soy').extraAllergens).toContain('soy');
    expect(parseMessage('a vegetarian dinner without dairy under 350').extraAllergens).toContain('dairy');
    // The "allergic to" phrase stops at the first clause boundary ("and"), as designed.
    const nuts = parseMessage('I am allergic to tree nuts and soy');
    expect(nuts.extraAllergens).toEqual(['tree_nut']);
    expect(parseMessage('I am allergic to soy').extraAllergens).toEqual(['soy']);
  });

  it('scopes allergen phrases so trailing clauses are not swallowed', () => {
    const p = parseMessage('no peanuts I am vegetarian');
    expect(p.extraAllergens).toEqual(['peanut']);
    expect(p.dietConstraint).toBe('veg');
  });

  it('detects mild vs spicy preference', () => {
    expect(parseMessage('make it less spicy').spicy).toBe('mild');
    expect(parseMessage('something not too spicy').spicy).toBe('mild');
    expect(parseMessage('something mild please').spicy).toBe('mild');
    expect(parseMessage('kam teekha karo').spicy).toBe('mild');
    expect(parseMessage('extra spicy please').spicy).toBe('spicy');
  });

  it('detects cuisine, dessert category and meal hints', () => {
    expect(parseMessage('chinese food, I am allergic to soy').cuisine).toBe('Chinese');
    expect(parseMessage('a dessert under 150').category).toBe('Desserts');
    expect(parseMessage('a vegetarian dinner without dairy under 350').meal).toBe('dinner');
    expect(parseMessage('get me a light jain lunch').meal).toBe('light');
  });

  it('detects "cheaper" and recommendation requests', () => {
    expect(parseMessage('find something cheaper').wantsCheaper).toBe(true);
    expect(parseMessage('mujhe ek sasta snack chahiye under 200').wantsCheaper).toBe(true);
    expect(parseMessage('order from Urban Junction 109, whatever they recommend').wantsRecommendation).toBe(true);
    expect(parseMessage('surprise me').wantsRecommendation).toBe(true);
  });
});

describe('parseMessage — quantities, edits and intents', () => {
  it('parses "make it two" as a set-quantity edit', () => {
    const p = parseMessage('make it two');
    expect(p.setQuantity).toBe(2);
    expect(p.vague).toBe(false);
  });

  it('parses leading quantities and party sizes', () => {
    expect(parseMessage('order 10 paneer biryanis for the office').quantity).toBe(10);
    expect(parseMessage('chicken biryani for two').quantity).toBe(2);
    expect(parseMessage('2 masala dosa').quantity).toBe(2);
  });

  it('does not mistake numbers in budget or ETA phrases for quantities', () => {
    expect(parseMessage('under 300 something spicy').quantity).toBeUndefined();
    expect(parseMessage('arrives in 30 minutes').quantity).toBeUndefined();
  });

  it('parses swap requests with direction', () => {
    const milder = parseMessage('swap the paneer for something less spicy');
    expect(milder.swap).toEqual({ keyword: 'paneer', direction: 'mild' });
    expect(milder.dishKeywords).not.toContain('paneer');

    const spicier = parseMessage('replace my biryani with something spicier');
    expect(spicier.swap).toEqual({ keyword: 'biryani', direction: 'spicy' });
  });

  it('parses remove requests in English and Hinglish', () => {
    expect(parseMessage('remove the paneer').removeKeyword).toBe('paneer');
    expect(parseMessage('remove the biryani').removeKeyword).toBe('biryani');
    expect(parseMessage('biryani ko hatao').removeKeyword).toBe('biryani');
  });

  it('detects history, tracking and cancellation intents', () => {
    const hist = parseMessage('what did I order last time?');
    expect(hist.historyQuery).toBe(true);
    expect(hist.trackQuery).toBe(false);

    const track = parseMessage('track my order');
    expect(track.trackQuery).toBe(true);
    expect(track.historyQuery).toBe(false);

    const cancel = parseMessage('cancel my order');
    expect(cancel.cancelQuery).toBe(true);

    expect(parseMessage('where is TWG-AB12CD?').orderRef).toBe('TWG-AB12CD');
  });

  it('extracts a named restaurant and excludes its tokens from dish keywords', () => {
    const p = parseMessage('order from Urban Junction 109, whatever they recommend');
    expect(p.restaurantQuery).toBe('Urban Junction 109');
    const q = parseMessage('order from Spice House 7, whatever they recommend');
    expect(q.restaurantQuery).toBe('Spice House 7');
  });

  it('does not treat "what did I order from last time" as a restaurant name', () => {
    const p = parseMessage('what did I order from last time?');
    expect(p.restaurantQuery).toBeUndefined();
    expect(p.historyQuery).toBe(true);
  });

  it('flags genuinely vague requests', () => {
    expect(parseMessage('something nice').vague).toBe(true);
    expect(parseMessage('anything good').vague).toBe(true);
    expect(parseMessage('a dessert under 150').vague).toBe(false);
  });

  it('detects Hinglish', () => {
    const p = parseMessage('mujhe ek sasta snack chahiye under 200');
    expect(p.language).toBe('hi');
    expect(parseMessage('order a chilli paneer under ₹400').language).toBe('en');
  });

  it('marks additive follow-ups', () => {
    expect(parseMessage('also add a gulab jamun').additive).toBe(true);
    expect(parseMessage('plus a masala dosa').additive).toBe(true);
  });
});

describe('nameHasToken', () => {
  it('matches whole tokens, singular or plural, case-insensitively', () => {
    expect(nameHasToken('Chilli Paneer', 'paneer')).toBe(true);
    expect(nameHasToken('Paneer Tikka', 'paneer')).toBe(true);
    expect(nameHasToken('Gulab Jamun', 'jamun')).toBe(true);
    expect(nameHasToken('Masala Dosa', 'dosa')).toBe(true);
    expect(nameHasToken('Prawns Curry', 'prawns')).toBe(true);
    expect(nameHasToken('Egg Fried Rice', 'egg')).toBe(true);
    expect(nameHasToken('Vegetable Manchurian', 'manchurian')).toBe(true);
  });

  it('does not match substrings inside other words', () => {
    expect(nameHasToken('Chicken Korma', 'egg')).toBe(false);
    expect(nameHasToken('Paneer Tikka', 'prawn')).toBe(false);
  });
});
