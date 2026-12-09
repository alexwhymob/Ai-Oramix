import { apiRequest } from './apiClient';

const ENTITY_NAMES = [
  'Customer',
  'Assessment',
  'AssessmentTemplate',
  'AssessmentAnswer',
  'PresentationTemplate',
  'ReportTemplate',
  'ReportSection',
  'NotificationTemplate',
  'MaturityPreset',
  'MaturityLevel',
  'HtmlReportConfig',
  'Pillar',
  'Question',
  'Report',
  'ConsultantNote',
  'User',
  'LlmAuditLog'
];

export function createEntitiesClient() {
  return Object.fromEntries(
    ENTITY_NAMES.map(entityName => [entityName, createEntityClient(entityName)])
  );
}

function createEntityClient(entityName) {
  return {
    list: (sortBy, limit) => listEntity(entityName, { sortBy, limit }),
    filterAll: (query, sortBy) => listAllEntities(entityName, query, sortBy),
    filter: (query, sortBy, limit) => listEntity(entityName, { query, sortBy, limit }),
    get: (id) => apiRequest(`/entities/${entityName}/${encodeURIComponent(id)}`),
    create: (data) => apiRequest(`/entities/${entityName}`, {
      method: 'POST',
      body: JSON.stringify(data)
    }),
    bulkCreate: (records) => apiRequest(`/entities/${entityName}/bulk`, {
      method: 'POST',
      body: JSON.stringify(records)
    }),
    update: (id, data) => apiRequest(`/entities/${entityName}/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
    delete: (id) => apiRequest(`/entities/${entityName}/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    })
  };
}

async function listAllEntities(entityName, query, sortBy) {
  const pageSize = 100;
  const records = [];
  let page;
  do {
    page = await listEntity(entityName, { query, sortBy, limit: pageSize, skip: records.length });
    records.push(...page);
  } while (page.length === pageSize);
  return records;
}

function listEntity(entityName, { query, sortBy, limit, skip } = {}) {
  const searchParams = new URLSearchParams();

  if (query && Object.keys(query).length > 0) {
    searchParams.set('q', JSON.stringify(query));
  }
  if (sortBy) {
    searchParams.set('sort_by', sortBy);
  }
  if (limit) {
    searchParams.set('limit', String(limit));
  }
  if (skip) {
    searchParams.set('skip', String(skip));
  }

  const queryString = searchParams.toString();
  return apiRequest(`/entities/${entityName}${queryString ? `?${queryString}` : ''}`);
}
