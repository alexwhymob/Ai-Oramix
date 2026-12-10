import { ArchivedFile, Assessment, AssessmentAnswer, ConsultantNote, Customer, Report } from '../models/index.js';
import { deleteArchivedExport } from './objectStorage.service.js';

const MIN_REASON_LENGTH = 10;
const MAX_REASON_LENGTH = 500;

export async function deleteCustomerCascade({ customerId, confirmation, reason }) {
  let stage = 'validation';
  const completed = [];
  try {
    validateDeletionRequest({ customerId, confirmation, reason });

    stage = 'customer_lookup';
    const customer = await Customer.findOne({ id: customerId }).lean();
    if (!customer) throwNotFound();
    if (confirmation.trim() !== customer.company) throwConfirmationMismatch();

    stage = 'assessment_lookup';
    const directAssessments = await Assessment.find({ customer_id: customerId }).select('id').lean();
    const directIds = directAssessments.map((assessment) => assessment.id);
    const linkedSubAssessments = directIds.length
      ? await Assessment.find({ parent_assessment_id: { $in: directIds } }).select('id').lean()
      : [];
    const assessmentIds = [...new Set([...directIds, ...linkedSubAssessments.map((assessment) => assessment.id)])];

    const filter = assessmentIds.length ? { assessment_id: { $in: assessmentIds } } : null;
    stage = 'archived_files_lookup';
    const archivedFiles = await ArchivedFile.find({ $or: [{ customer_id: customerId }, ...(filter ? [filter] : [])] }).lean();
    stage = 'archived_files_delete';
    for (const file of archivedFiles) {
      await deleteArchivedExport(file.object_key);
      await ArchivedFile.deleteOne({ _id: file._id });
    }
    completed.push('archivedFiles');
    stage = 'related_record_count';
    const [reports, answers, notes] = await Promise.all([
      filter ? Report.countDocuments(filter) : 0,
      filter ? AssessmentAnswer.countDocuments(filter) : 0,
      filter ? ConsultantNote.countDocuments(filter) : 0
    ]);

    // Standalone MongoDB servers do not support multi-document transactions.
    // Delete dependent records first and the customer last, so a failure leaves
    // the customer available for an idempotent retry of the cascade.
    if (filter) {
      stage = 'reports_delete';
      await Report.deleteMany(filter);
      completed.push('reports');
      stage = 'answers_delete';
      await AssessmentAnswer.deleteMany(filter);
      completed.push('answers');
      stage = 'consultant_notes_delete';
      await ConsultantNote.deleteMany(filter);
      completed.push('consultantNotes');
      stage = 'assessments_delete';
      await Assessment.deleteMany({ id: { $in: assessmentIds } });
      completed.push('assessments');
    }
    stage = 'customer_delete';
    const customerDeletion = await Customer.deleteOne({ id: customerId });
    completed.push('customer');

    return {
      deleted: {
        customer: customerDeletion.deletedCount,
        assessments: assessmentIds.length,
        reports,
        answers,
        consultantNotes: notes,
        archivedFiles: archivedFiles.length
      },
      reason: reason.trim()
    };
  } catch (error) {
    error.cascadeFailure = { stage, completed };
    throw error;
  }
}

export function validateDeletionRequest({ customerId, confirmation, reason } = {}) {
  if (!customerId || typeof customerId !== 'string') {
    const error = new Error('customerId is required');
    error.status = 400;
    error.code = 'customer_id_required';
    throw error;
  }
  if (!confirmation || typeof confirmation !== 'string') {
    const error = new Error('Type the company name to confirm deletion');
    error.status = 400;
    error.code = 'deletion_confirmation_required';
    throw error;
  }
  const normalizedReason = String(reason || '').trim();
  if (normalizedReason.length < MIN_REASON_LENGTH || normalizedReason.length > MAX_REASON_LENGTH) {
    const error = new Error(`A deletion reason must contain ${MIN_REASON_LENGTH}-${MAX_REASON_LENGTH} characters`);
    error.status = 400;
    error.code = 'deletion_reason_invalid';
    throw error;
  }
}

function throwNotFound() {
  const error = new Error('Customer not found');
  error.status = 404;
  error.code = 'customer_not_found';
  throw error;
}

function throwConfirmationMismatch() {
  const error = new Error('The company name confirmation does not match');
  error.status = 400;
  error.code = 'deletion_confirmation_mismatch';
  throw error;
}
