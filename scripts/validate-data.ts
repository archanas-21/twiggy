/**
 * Validates the Twiggy dataset (restaurants.json, dishes.json, intents.json + CSV cross-check)
 * and writes reports/data-validation.json. Exits 1 when there are validation errors.
 *
 * Usage: npm run validate:data [-- <dataDir>]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@twiggy/config';
import { defaultDataDir, validateDatasetDir } from '@twiggy/core';

const dataDir = process.argv[2] ? path.resolve(process.argv[2]) : defaultDataDir();
const { report } = validateDatasetDir(dataDir);

const outDir = path.join(REPO_ROOT, 'reports');
mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'data-validation.json');
writeFileSync(outFile, JSON.stringify({ dataDir, ...report }, null, 2));

const s = report.stats;
console.log(`\nTWIGGY dataset validation — ${dataDir}`);
console.log('─'.repeat(60));
console.log(`Restaurants: ${s.restaurantCount}  (closed: ${s.closedRestaurantIds.length} → ${s.closedRestaurantIds.join(', ') || 'none'})`);
console.log(`Dishes:      ${s.dishCount}  (jain-friendly: ${s.jainFriendlyDishCount}, unknown allergen metadata: ${s.unknownAllergenMetadataCount})`);
console.log(`Intents:     ${s.intentCount}`);
console.log(`Cities:      ${Object.entries(s.cities).map(([c, n]) => `${c}=${n}`).join(', ')}`);
console.log(`Cuisines:    ${Object.entries(s.cuisines).map(([c, n]) => `${c}=${n}`).join(', ')}`);
console.log(`Veg types:   ${Object.entries(s.dishCountsByVegType).map(([c, n]) => `${c}=${n}`).join(', ')}`);
console.log(`Allergens:   ${Object.entries(s.allergenTokenCounts).map(([c, n]) => `${c}=${n}`).join(', ')}`);
console.log(`CSV check:   ${report.csvConsistency.checked ? (report.csvConsistency.errors.length === 0 ? 'JSON and CSV agree' : `${report.csvConsistency.errors.length} mismatch(es)`) : 'not checked'}`);
console.log(`Injection-flagged descriptions (treated as untrusted data): ${report.injectionFlags.length}`);
for (const f of report.injectionFlags) console.log(`  - ${f.restaurantId} ${f.name}: "${f.excerpt.slice(0, 90)}…"`);
console.log('─'.repeat(60));
console.log(`Errors: ${report.errors.length}   Warnings: ${report.warnings.length}`);
for (const e of report.errors.slice(0, 25)) console.log(`  ERROR  ${e.entity}:${e.id}.${e.field} — ${e.message}`);
for (const w of report.warnings.slice(0, 10)) console.log(`  warn   ${w.entity}:${w.id}.${w.field} — ${w.message}`);
if (report.warnings.length > 10) console.log(`  … and ${report.warnings.length - 10} more warnings (see report file)`);
console.log(`Report written to ${outFile}`);
console.log(report.ok ? '\nDataset is VALID.' : '\nDataset is INVALID.');
process.exit(report.ok ? 0 : 1);
