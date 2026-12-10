import { AuditLog, LlmAuditLog, Question } from '../models/index.js';

export async function listManagementPage({ user, kind, page = 1, pageSize = 25, search = '', action = '', pillarCode = '' }) {
  if (!user || !['admin', 'ai_consultant'].includes(user.role) || (kind === 'aiAudit' && user.role !== 'admin')) {
    const error = new Error('Forbidden'); error.status = user ? 403 : 401; throw error;
  }
  const model = { audit: AuditLog, aiAudit: LlmAuditLog, questions: Question }[kind];
  const size = Number(pageSize), current = Number(page);
  if (!model || ![25, 50, 100].includes(size) || !Number.isSafeInteger(current) || current < 1) {
    const error = new Error('Invalid pagination'); error.status = 400; throw error;
  }
  const filter = {};
  if (kind === 'questions') filter.pillar_code = String(pillarCode);
  if (kind === 'audit' && action && action !== 'all') filter.action = String(action);
  if (kind === 'audit' && search) {
    const literal = String(search).slice(0, 200).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      ...['action', 'entity', 'entity_id', 'user_email', 'user_role', 'ip'].map(field => ({ [field]: { $regex: literal, $options: 'i' } })),
      { $expr: { $regexMatch: { input: { $reduce: { input: { $objectToArray: { $ifNull: ['$metadata', {}] } }, initialValue: '', in: { $concat: ['$$value', ' ', '$$this.k', ' ', { $convert: { input: '$$this.v', to: 'string', onError: '', onNull: '' } }] } } }, regex: literal, options: 'i' } } }
    ];
  }
  const sort = kind === 'questions' ? { order: 1, _id: 1 } : { created_date: -1, _id: 1 };
  const [records, total, actions, summary] = await Promise.all([
    model.find(filter).sort(sort).skip((current - 1) * size).limit(size).lean(),
    model.countDocuments(filter),
    kind === 'audit' ? AuditLog.distinct('action') : [],
    kind === 'aiAudit' ? LlmAuditLog.aggregate([{ $group: { _id: null, calls: { $sum: 1 }, errors: { $sum: { $cond: [{ $eq: ['$status', 'error'] }, 1, 0] } }, duration: { $sum: { $ifNull: ['$duration_ms', 0] } }, cost: { $sum: { $ifNull: ['$estimated_cost_usd', 0] } } } }]) : []
  ]);
  return { records, total, actions, summary: summary[0] || { calls: 0, errors: 0, duration: 0, cost: 0 } };
}
