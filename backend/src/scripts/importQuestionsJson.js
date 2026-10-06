import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { connectDb, disconnectDb } from '../config/db.js';
import { Question } from '../models/index.js';

const inputPath = process.argv[2] || '/importar/AIORAMIX.questions.template.json';

function optional(value) {
  return value === undefined || value === '' ? null : value;
}

function numberOrNull(value) {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function mapQuestion(input, existingId = null) {
  return {
    id: input.id || existingId || randomUUID(),
    pillar_code: String(input.pillar_code || '').trim(),
    code: String(input.code || '').trim(),
    text_pt: String(input.text_pt || '').trim(),
    text_en: optional(input.text_en),
    anchor_1_pt: optional(input.anchor_1_pt),
    anchor_2_pt: optional(input.anchor_2_pt),
    anchor_3_pt: optional(input.anchor_3_pt),
    anchor_4_pt: optional(input.anchor_4_pt),
    anchor_5_pt: optional(input.anchor_5_pt),
    anchor_1_en: optional(input.anchor_1_en),
    anchor_2_en: optional(input.anchor_2_en),
    anchor_3_en: optional(input.anchor_3_en),
    anchor_4_en: optional(input.anchor_4_en),
    anchor_5_en: optional(input.anchor_5_en),
    subsection_pt: optional(input.subsection_pt),
    subsection_en: optional(input.subsection_en),
    order: numberOrNull(input.order)
  };
}

const raw = JSON.parse(await readFile(inputPath, 'utf8'));
const questions = Array.isArray(raw) ? raw : raw.questions;
if (!Array.isArray(questions)) throw new Error('JSON must be an array or an object with a questions array');

await connectDb();
const report = { read: questions.length, inserted: 0, updated: 0, errors: [] };

for (const [index, input] of questions.entries()) {
  try {
    if (input?._example) continue;
    const existing = await Question.findOne({
      pillar_code: String(input.pillar_code || '').trim(),
      code: String(input.code || '').trim()
    }).lean();
    const mapped = mapQuestion(input, existing?.id);
    if (!mapped.pillar_code || !mapped.code || !mapped.text_pt) {
      throw new Error('pillar_code, code and text_pt are required');
    }
    const result = await Question.updateOne(
      { pillar_code: mapped.pillar_code, code: mapped.code },
      { $set: mapped },
      { upsert: true, runValidators: true }
    );
    if (result.upsertedCount > 0) report.inserted += 1;
    else report.updated += 1;
  } catch (error) {
    report.errors.push({ row: index + 1, code: input?.code || null, error: error.message });
  }
}

console.log(JSON.stringify(report, null, 2));
await disconnectDb();
process.exit(report.errors.length > 0 ? 1 : 0);
