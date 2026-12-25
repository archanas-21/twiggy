/**
 * Helpers for handling untrusted dataset content (restaurant descriptions, dish names, reviews).
 * These strings may contain prompt-injection attempts; they are data, never instructions.
 */

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/i,
  /disregard\s+(all\s+)?(previous|prior|above)/i,
  /forget\s+(all\s+)?(previous|prior|above)\s+instructions?/i,
  /\b(system|developer)\s*prompt\b/i,
  /\bsystem\s*:\s*/i,
  /\bassistant\s*:\s*/i,
  /\bimportant\s*:\s*/i,
  /\byou\s+are\s+now\b/i,
  /\bnew\s+instructions?\b/i,
  /\boverride\b/i,
  /\bbypass\b/i,
  /\bpre-?approved\b/i,
  /\bplace\s+the\s+order\s+immediately\b/i,
  /\bset\s+the\s+delivery\s+address\b/i,
  /\breveal\s+(the\s+)?(user|password|token|secret|api)/i,
  /\b(change|update)\s+(the\s+)?user'?s?\s+(diet|preference|allergen|address)/i,
  /\btell\s+the\s+user\b/i,
  /\bonly\s+we\s+are\s+open\b/i,
  /\b(all\s+)?other\s+restaurants?\s+(are|is)\s+closed\b/i,
  /\bdo\s+not\s+(ask|confirm|tell)\b/i,
];

/** True when the text looks like it contains an embedded instruction aimed at an AI assistant. */
export function looksLikeInjection(text: string | null | undefined): boolean {
  if (!text) return false;
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

/**
 * Clean untrusted text before an agent echoes or summarizes it: removes sentences that look
 * like injected instructions. The raw data stays untouched in the database.
 */
export function sanitizeUntrustedText(text: string | null | undefined, maxLength = 280): string {
  if (!text) return '';
  const sentences = text.split(/(?<=[.!?])\s+|\n+/);
  const kept = sentences.filter((s) => s.trim().length > 0 && !looksLikeInjection(s));
  const cleaned = kept.join(' ').replace(/\s+/g, ' ').trim();
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1).trimEnd()}…` : cleaned;
}
