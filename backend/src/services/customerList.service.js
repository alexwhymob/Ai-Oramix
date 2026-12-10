import { Assessment, Customer } from '../models/index.js';
import { buildEntityAccessFilter } from '../entities/entityAccess.js';

export async function listCustomerPage({ user, page = 1, pageSize = 25, search = '', sector = '', template = '', status = '' }) {
  const size = Number(pageSize);
  const currentPage = Number(page);
  if (![25, 50, 100].includes(size) || !Number.isSafeInteger(currentPage) || currentPage < 1) {
    const error = new Error('Invalid pagination'); error.status = 400; throw error;
  }
  const access = await buildEntityAccessFilter({ entityName: 'Customer', action: 'list', user });
  const terms = [access];
  if (sector) terms.push({ sector });
  if (search) {
    const literal = String(search).slice(0, 200).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    terms.push({ $or: ['name', 'company', 'email'].map(field => ({ [field]: { $regex: literal, $options: 'i' } })) });
  }
  const pipeline = [
    { $match: { $and: terms } },
    { $lookup: { from: Assessment.collection.name, localField: 'id', foreignField: 'customer_id', pipeline: [{ $project: { id: 1, customer_id: 1, assessment_type: 1, parent_assessment_id: 1, assessment_template_id: 1, status: 1, created_date: 1, reviewed_by_consultant: 1 } }], as: 'assessments' } },
    { $unset: 'qr_token' },
    { $set: { mainAssessment: { $arrayElemAt: [{ $sortArray: { input: { $filter: { input: '$assessments', as: 'a', cond: { $ne: ['$$a.assessment_type', 'sub_assessment'] } } }, sortBy: { created_date: -1, _id: 1 } } }, 0] } } },
    ...(template ? [{ $match: { 'mainAssessment.assessment_template_id': template } }] : []),
    ...(status ? [{ $match: status === 'no_assessment' ? { mainAssessment: null } : { 'mainAssessment.status': status } }] : []),
    { $sort: { created_date: -1, _id: 1 } },
    { $facet: { records: [{ $skip: (currentPage - 1) * size }, { $limit: size }], total: [{ $count: 'value' }] } }
  ];
  const [result] = await Customer.aggregate(pipeline);
  return { records: result.records, total: result.total[0]?.value || 0 };
}
