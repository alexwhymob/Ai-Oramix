import { Assessment, Customer } from '../models/index.js';
import { buildEntityAccessFilter } from '../entities/entityAccess.js';

export async function getDashboard({ user, page = 1, pageSize = 20 }) {
  const size = Number(pageSize), current = Number(page);
  if (![20, 40, 80].includes(size) || !Number.isSafeInteger(current) || current < 1) {
    const error = new Error('Invalid pagination'); error.status = 400; throw error;
  }
  const [customerAccess, assessmentAccess] = await Promise.all([
    buildEntityAccessFilter({ entityName: 'Customer', action: 'list', user }),
    buildEntityAccessFilter({ entityName: 'Assessment', action: 'list', user })
  ]);
  const filter = { $and: [assessmentAccess, { assessment_type: { $ne: 'sub_assessment' } }] };
  const completedFilter = { $and: [filter, { status: 'completed' }] };
  const [customerCount, counts, distribution, completed, recent] = await Promise.all([
    Customer.countDocuments(customerAccess),
    Assessment.aggregate([{ $match: filter }, { $group: { _id: '$status', count: { $sum: 1 }, scoreSum: { $sum: { $ifNull: ['$global_score', 0] } } } }]),
    Assessment.aggregate([{ $match: completedFilter }, { $group: { _id: { score: '$global_score', template: '$assessment_template_id' }, count: { $sum: 1 } } }]),
    Assessment.find(completedFilter).sort({ completed_at: -1, _id: 1 }).skip((current - 1) * size).limit(size).lean(),
    Assessment.find(filter).sort({ completed_at: -1, _id: 1 }).limit(10).lean()
  ]);
  const ids = [...new Set([...completed, ...recent].map(item => item.customer_id))];
  const customers = await Customer.find({ $and: [customerAccess, { id: { $in: ids } }] }).select('id name company').lean();
  const done = counts.find(item => item._id === 'completed');
  return { customerCount, completedCount: done?.count || 0, inProgressCount: counts.find(item => item._id === 'in_progress')?.count || 0, scoreSum: done?.scoreSum || 0, distribution, completed, recent, customers };
}
