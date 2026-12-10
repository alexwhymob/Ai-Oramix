import { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Plus, Search, QrCode, Edit2, Trash2, ClipboardList, X, Loader2, Database, Award, Filter } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import QRCodeDisplay from '@/components/QRCodeDisplay';
import { base44 } from '@/api/base44Client';
import { useCurrentUser } from '@/lib/useCurrentUser';
import { toast } from 'sonner';

const SECTORS = ['Tecnologia', 'Saude', 'Industria', 'Retalho', 'Servicos Financeiros', 'Educacao', 'Energia', 'Logistica', 'Construcao', 'Outro'];
const SIZES = ['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+'];
const EMPTY = {
  name: '',
  email: '',
  company: '',
  role: '',
  sector: '',
  company_size: '',
  language: 'pt',
  phone: '',
  notes: '',
  account_manager_id: '',
  template_id: ''
};

export default function AdminCustomers() {
  const { isAdmin, isAccountManager, isAiConsultant } = useCurrentUser();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editCustomer, setEditCustomer] = useState(null);
  const [qrCustomer, setQrCustomer] = useState(null);
  const [deleteCustomer, setDeleteCustomer] = useState(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [filterTemplate, setFilterTemplate] = useState('');
  const [filterSector, setFilterSector] = useState('');
  const [filterCompletion, setFilterCompletion] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [selected, setSelected] = useState({});
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkFailures, setBulkFailures] = useState([]);

  const { data: customerPage, isLoading: loadingCustomers, isError: customersError } = useQuery({
    queryKey: ['customer-page', page, pageSize, search, filterSector, filterTemplate, filterCompletion],
    queryFn: () => base44.functions.invoke('listCustomerPage', { page, pageSize, search, sector: filterSector, template: filterTemplate, status: filterCompletion }).then(result => result.data)
  });
  const { data: accountManagers = [] } = useQuery({
    queryKey: ['account_managers'],
    queryFn: () => base44.entities.User.list(),
    enabled: !isAccountManager && !isAiConsultant
  });
  const { data: templates = [] } = useQuery({
    queryKey: ['all_templates'],
    queryFn: () => base44.entities.AssessmentTemplate.list('order')
  });

  const amUsers = useMemo(
    () => accountManagers.filter((userRecord) => userRecord.role === 'account_manager'),
    [accountManagers]
  );

  const customers = useMemo(() => customerPage?.records || [], [customerPage]);
  const assessments = useMemo(() => customers.flatMap(customer => customer.assessments || []), [customers]);

  const mainAssessmentMap = useMemo(() => {
    const map = {};
    assessments
      .filter((assessment) => assessment.assessment_type !== 'sub_assessment')
      .forEach((assessment) => {
        if (!map[assessment.customer_id] || assessment.created_date > map[assessment.customer_id].created_date) {
          map[assessment.customer_id] = assessment;
        }
      });
    return map;
  }, [assessments]);

  const subAssessmentMap = useMemo(() => {
    const map = {};
    assessments
      .filter((assessment) => assessment.assessment_type === 'sub_assessment' && assessment.parent_assessment_id)
      .forEach((assessment) => {
        if (!map[assessment.parent_assessment_id]) {
          map[assessment.parent_assessment_id] = [];
        }
        map[assessment.parent_assessment_id].push(assessment);
      });
    return map;
  }, [assessments]);

  const templateMap = useMemo(() => {
    const map = {};
    templates.forEach((template) => {
      map[template.id] = template;
    });
    return map;
  }, [templates]);

  const filtered = customers;
  const total = customerPage?.total || 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const selectedCustomers = Object.values(selected);
  const allVisibleSelected = filtered.length > 0 && filtered.every(customer => selected[customer.id]);

  const activeFiltersCount = [filterTemplate, filterSector, filterCompletion].filter(Boolean).length;

  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const openCreate = () => {
    setForm(EMPTY);
    setEditCustomer(null);
    setSaveError('');
    setFormOpen(true);
  };

  const openEdit = (customer) => {
    const assessment = mainAssessmentMap[customer.id];
    setForm({
      name: customer.name || '',
      email: customer.email || '',
      company: customer.company || '',
      role: customer.role || '',
      sector: customer.sector || '',
      company_size: customer.company_size || '',
      language: customer.language || 'pt',
      phone: customer.phone || '',
      notes: customer.notes || '',
      account_manager_id: customer.account_manager_id || '',
      template_id: assessment?.assessment_template_id || ''
    });
    setEditCustomer(customer);
    setSaveError('');
    setFormOpen(true);
  };

  const showExpiringQr = async (customer, assessment) => {
    if (assessment?.status === 'completed') return;
    try {
      const response = await base44.functions.invoke('quizSession', {
        action: 'renewInputAccess',
        assessmentId: assessment?.id,
        customerId: customer.id
      });
      setQrCustomer({
        ...customer,
        assessment_id: response.data?.assessmentId,
        access_token: response.data?.accessToken,
        access_expires_at: response.data?.accessExpiresAt
      });
      toast.success('A new 48-hour assessment link was generated.');
    } catch (error) {
      toast.error(error?.data?.message || error?.message || 'Unable to generate an assessment link.');
    }
  };

  const handleSave = async () => {
    if (!form.company_size) {
      setSaveError('Company size is required.');
      return;
    }

    setSaving(true);
    setSaveError('');

    try {
      if (editCustomer) {
        const { template_id, ...customerPayload } = form;
        await base44.entities.Customer.update(editCustomer.id, customerPayload);

        const assessment = mainAssessmentMap[editCustomer.id];
        if (assessment) {
          await base44.entities.Assessment.update(assessment.id, {
            assessment_template_id: template_id || null
          });
        }
      } else {
        const res = await base44.functions.invoke('quizSession', {
          action: 'adminRegister',
          form,
          templateId: form.template_id || undefined
        });

        if (res.data?.error === 'non_corporate_email') {
          setSaveError('Please use a corporate email address.');
          return;
        }

        if (res.data?.error === 'job_title_required') {
          setSaveError('Job title is required.');
          return;
        }

        setQrCustomer({
          ...res.data.customer,
          assessment_id: res.data.assessmentId,
          access_token: res.data.accessToken,
          access_expires_at: res.data.accessExpiresAt
        });
      }

      qc.invalidateQueries({ queryKey: ['all_customers'] });
      qc.invalidateQueries({ queryKey: ['customer-page'] });
      qc.invalidateQueries({ queryKey: ['all_assessments'] });
      setFormOpen(false);
    } catch (error) {
      setSaveError(error?.data?.message || error?.message || 'Unable to save customer. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteCustomer) return;
    setDeleting(true);
    try {
      const response = await base44.functions.invoke('deleteCustomerCascade', {
        customerId: deleteCustomer.id,
        confirmation: deleteConfirmation,
        reason: deleteReason
      });
      const deleted = response.data?.deleted || {};
      toast.success(`Customer deleted with ${deleted.assessments || 0} assessment(s) and related data.`);
      qc.invalidateQueries({ queryKey: ['all_assessments'] });
      qc.invalidateQueries({ queryKey: ['all_customers'] });
      qc.invalidateQueries({ queryKey: ['customer-page'] });
      setPage(1);
      setSelected(previous => { const next = { ...previous }; delete next[deleteCustomer.id]; return next; });
      setDeleteCustomer(null);
      setDeleteReason('');
      setDeleteConfirmation('');
    } catch (error) {
      toast.error(error?.data?.message || error?.message || 'Unable to delete customer.');
    } finally {
      setDeleting(false);
    }
  };

  const handleBulkDelete = async () => {
    setDeleting(true);
    const failures = [];
    const succeeded = [];
    for (const customer of selectedCustomers) {
      try {
        await base44.functions.invoke('deleteCustomerCascade', { customerId: customer.id, confirmation: customer.company, reason: deleteReason });
        succeeded.push(customer.id);
      } catch (error) {
        failures.push({ customer, message: error?.data?.message || error?.message || 'Erro desconhecido' });
      }
    }
    setSelected(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => !succeeded.includes(id))));
    setBulkFailures(failures);
    setDeleting(false);
    setPage(1);
    await Promise.all([qc.invalidateQueries({ queryKey: ['customer-page'] }), qc.invalidateQueries({ queryKey: ['all_assessments'] }), qc.invalidateQueries({ queryKey: ['all_customers'] })]);
    if (!failures.length) { setBulkOpen(false); setDeleteReason(''); setDeleteConfirmation(''); toast.success(`${succeeded.length} cliente(s) eliminados.`); }
    else toast.error(`${failures.length} cliente(s) não foram eliminados.`);
  };

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-white">Clientes / Customers</h1>
        {!isAiConsultant && (
          <Button onClick={openCreate} className="bg-blue-500 hover:bg-blue-600 gap-2 text-white">
            <Plus className="w-4 h-4" />
            Add Customer
          </Button>
        )}
      </div>

      <div className="relative mb-3">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
        <input
          value={search}
          onChange={(event) => { setSearch(event.target.value); setPage(1); }}
          placeholder="Search by name, company or email..."
          className="w-full bg-[#152233] border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-white/30 focus:outline-none focus:border-blue-500/50"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Filter className="w-3.5 h-3.5 text-white/30 flex-shrink-0" />

        <select
          value={filterTemplate}
          onChange={(event) => { setFilterTemplate(event.target.value); setPage(1); }}
          className="bg-[#152233] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white/70 focus:outline-none focus:border-blue-500/50 cursor-pointer"
        >
          <option value="">Todos os templates</option>
          {templates.map((template) => (
            <option key={template.id} value={template.id}>
              {template.name_pt}{template.name_en ? ` / ${template.name_en}` : ''}
            </option>
          ))}
        </select>

        <select
          value={filterSector}
          onChange={(event) => { setFilterSector(event.target.value); setPage(1); }}
          className="bg-[#152233] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white/70 focus:outline-none focus:border-blue-500/50 cursor-pointer"
        >
          <option value="">Todos os sectores</option>
          {SECTORS.map((sector) => <option key={sector} value={sector}>{sector}</option>)}
        </select>

        <select
          value={filterCompletion}
          onChange={(event) => { setFilterCompletion(event.target.value); setPage(1); }}
          className="bg-[#152233] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white/70 focus:outline-none focus:border-blue-500/50 cursor-pointer"
        >
          <option value="">Todos os estados</option>
          <option value="completed">Concluído</option>
          <option value="in_progress">Em curso</option>
          <option value="not_started">Não iniciado</option>
          <option value="no_assessment">Sem avaliação</option>
        </select>

        {activeFiltersCount > 0 && (
          <button
            onClick={() => {
              setFilterTemplate('');
              setFilterSector('');
              setFilterCompletion('');
              setPage(1);
            }}
            className="flex items-center gap-1 text-xs text-white/40 hover:text-white/70 transition-colors ml-1"
          >
            <X className="w-3 h-3" />
            Limpar filtros ({activeFiltersCount})
          </button>
        )}

        <span className="ml-auto text-xs text-white/30">
          {total} cliente{total !== 1 ? 's' : ''}
        </span>
      </div>

      {isAdmin && selectedCustomers.length > 0 && <div className="mb-3 flex items-center gap-3 text-white"><span>{selectedCustomers.length} selecionado(s)</span><Button variant="destructive" onClick={() => { setDeleteReason(''); setDeleteConfirmation(''); setBulkFailures([]); setBulkOpen(true); }}>Eliminar selecionados</Button><Button variant="outline" onClick={() => setSelected({})}>Limpar seleção</Button></div>}

      <div className="bg-[#152233] border border-white/10 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-white/10 text-white/40 text-xs">
                {isAdmin && <th className="px-4"><input type="checkbox" aria-label="Selecionar clientes desta página" checked={allVisibleSelected} onChange={(event) => setSelected(previous => { const next = { ...previous }; filtered.forEach(customer => { if (event.target.checked) next[customer.id] = customer; else delete next[customer.id]; }); return next; })} /></th>}
                <th className="text-left px-4 py-3 font-medium">Customer</th>
                <th className="text-left px-4 py-3 font-medium hidden md:table-cell">Company</th>
                <th className="text-left px-4 py-3 font-medium hidden lg:table-cell">Sector</th>
                <th className="text-left px-4 py-3 font-medium hidden lg:table-cell">Template</th>
                <th className="text-left px-4 py-3 font-medium">Status</th>
                <th className="text-left px-4 py-3 font-medium hidden xl:table-cell">Sub-Assessments</th>
                <th className="text-right px-4 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {filtered.map((customer) => {
                const assessment = mainAssessmentMap[customer.id];
                const relatedSubs = assessment ? (subAssessmentMap[assessment.id] || []) : [];
                const completedSubs = relatedSubs.filter((item) => item.status === 'completed').length;
                const inProgressSubs = relatedSubs.filter((item) => item.status === 'in_progress').length;
                const pendingSubs = relatedSubs.filter((item) => item.status === 'not_started').length;

                return (
                  <tr key={customer.id} className="hover:bg-white/5 transition-colors">
                    {isAdmin && <td className="px-4"><input type="checkbox" aria-label={`Selecionar ${customer.name}`} checked={!!selected[customer.id]} onChange={(event) => setSelected(previous => { const next = { ...previous }; if (event.target.checked) next[customer.id] = customer; else delete next[customer.id]; return next; })} /></td>}
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-white">{customer.name}</div>
                      <div className="text-xs text-white/40">{customer.email}</div>
                    </td>
                    <td className="px-4 py-3.5 hidden md:table-cell">
                      <div className="text-white/80">{customer.company}</div>
                      <div className="text-xs text-white/40">{customer.role}</div>
                    </td>
                    <td className="px-4 py-3.5 hidden lg:table-cell text-white/60">{customer.sector || '—'}</td>
                    <td className="px-4 py-3.5 hidden lg:table-cell text-white/60">
                      {assessment?.assessment_template_id && templateMap[assessment.assessment_template_id]
                        ? (templateMap[assessment.assessment_template_id].name_pt || templateMap[assessment.assessment_template_id].name_en)
                        : '—'}
                    </td>
                    <td className="px-4 py-3.5">
                      {!assessment ? (
                        <span className="text-xs text-white/30">No assessment</span>
                      ) : assessment.status === 'completed' && assessment.reviewed_by_consultant ? (
                        <span className="inline-flex items-center gap-1 text-xs text-amber-300 bg-amber-400/15 border border-amber-400/30 px-2 py-0.5 rounded-full font-medium">
                          <Award className="w-3 h-3" />
                          Reviewed
                        </span>
                      ) : assessment.status === 'completed' ? (
                        <span className="text-xs text-green-400 bg-green-400/10 px-2 py-0.5 rounded-full">Completed</span>
                      ) : assessment.status === 'in_progress' ? (
                        <span className="text-xs text-yellow-400 bg-yellow-400/10 px-2 py-0.5 rounded-full">In Progress</span>
                      ) : (
                        <span className="text-xs text-white/30 bg-white/5 px-2 py-0.5 rounded-full">Not Started</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 hidden xl:table-cell">
                      {!assessment || assessment.status !== 'completed' ? (
                        <span className="text-xs text-white/20">—</span>
                      ) : !relatedSubs.length ? (
                        <span className="text-xs text-white/30">Not triggered</span>
                      ) : completedSubs === relatedSubs.length ? (
                        <div className="flex items-center gap-1.5">
                          <Database className="w-3 h-3 text-orange-400" />
                          <span className="text-xs text-orange-300 bg-orange-400/10 px-2 py-0.5 rounded-full">Completed: {completedSubs}</span>
                        </div>
                      ) : inProgressSubs > 0 ? (
                        <div className="flex items-center gap-1.5">
                          <Database className="w-3 h-3 text-yellow-400" />
                          <span className="text-xs text-yellow-400 bg-yellow-400/10 px-2 py-0.5 rounded-full">In Progress: {inProgressSubs}</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <Database className="w-3 h-3 text-orange-500" />
                          <span className="text-xs text-orange-400 bg-orange-500/10 px-2 py-0.5 rounded-full">Pending: {pendingSubs}</span>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-end gap-1">
                        {assessment?.status === 'completed' && (
                          <Link to={`/admin/assessment/${assessment.id}`} title="View assessment">
                            <Button variant="ghost" size="icon" className="w-7 h-7 text-white/40 hover:text-white">
                              <ClipboardList className="w-3.5 h-3.5" />
                            </Button>
                          </Link>
                        )}
                        {!isAiConsultant && (!assessment || assessment.status !== 'completed') && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="w-7 h-7 text-white/40 hover:text-blue-400"
                            onClick={() => showExpiringQr(customer, assessment)}
                            title="Show QR"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                          </Button>
                        )}
                        {!isAiConsultant && (
                          <Button variant="ghost" size="icon" className="w-7 h-7 text-white/40 hover:text-white" onClick={() => openEdit(customer)}>
                            <Edit2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                        {isAdmin && (
                          <Button variant="ghost" size="icon" className="w-7 h-7 text-white/40 hover:text-red-400" onClick={() => { setDeleteCustomer(customer); setDeleteReason(''); setDeleteConfirmation(''); }}>
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={isAdmin ? 8 : 7} className="px-4 py-8 text-center text-white/30 text-sm">{loadingCustomers ? 'A carregar clientes...' : customersError ? 'Não foi possível carregar os clientes.' : 'No customers found'}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      <div className="flex items-center justify-end gap-3 mt-4 text-sm text-white/70"><label htmlFor="customer-page-size">Por página</label><select id="customer-page-size" className="bg-[#152233] border border-white/10 rounded p-1" value={pageSize} onChange={event => { setPageSize(Number(event.target.value)); setPage(1); }}>{[25, 50, 100].map(size => <option key={size} value={size}>{size}</option>)}</select><Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</Button><span>Página {page} de {pageCount}</span><Button variant="outline" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>Próxima</Button></div>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editCustomer ? 'Edit Customer' : 'Add Customer'}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2"><Label>Full Name *</Label><Input value={form.name} onChange={(event) => set('name', event.target.value)} className="mt-1" /></div>
            <div className="col-span-2"><Label>Email *</Label><Input type="email" value={form.email} onChange={(event) => set('email', event.target.value)} className="mt-1" /></div>
            <div className="col-span-2"><Label>Company *</Label><Input value={form.company} onChange={(event) => set('company', event.target.value)} className="mt-1" /></div>
            <div><Label>Job Title *</Label><Input value={form.role} onChange={(event) => set('role', event.target.value)} className="mt-1" /></div>
            <div><Label>Phone</Label><Input value={form.phone} onChange={(event) => set('phone', event.target.value)} className="mt-1" /></div>
            <div>
              <Label>Sector</Label>
              <Select value={form.sector} onValueChange={(value) => set('sector', value)}>
                <SelectTrigger className="mt-1"><SelectValue placeholder="Select" /></SelectTrigger>
                <SelectContent>{SECTORS.map((sector) => <SelectItem key={sector} value={sector}>{sector}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label>Company Size *</Label>
              <Select value={form.company_size} onValueChange={(value) => set('company_size', value)}>
                <SelectTrigger className="mt-1"><SelectValue placeholder="Select" /></SelectTrigger>
                <SelectContent>{SIZES.map((size) => <SelectItem key={size} value={size}>{size}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label>Language</Label>
              <Select value={form.language} onValueChange={(value) => set('language', value)}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="pt">PT Português</SelectItem>
                  <SelectItem value="en">EN English</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-2">
              <Label>Assessment Template {!editCustomer && '*'}</Label>
              <Select value={form.template_id || 'none'} onValueChange={(value) => set('template_id', value === 'none' ? '' : value)}>
                <SelectTrigger className="mt-1"><SelectValue placeholder="Select template..." /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">— None —</SelectItem>
                  {templates.filter((template) => template.active).map((template) => (
                    <SelectItem key={template.id} value={template.id}>
                      {template.name_pt}{template.name_en ? ` / ${template.name_en}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-2">
              <Label>Account Manager</Label>
              <Select value={form.account_manager_id || 'none'} onValueChange={(value) => set('account_manager_id', value === 'none' ? '' : value)}>
                <SelectTrigger className="mt-1"><SelectValue placeholder="Assign account manager..." /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">— None —</SelectItem>
                  {amUsers.map((userRecord) => <SelectItem key={userRecord.id} value={userRecord.id}>{userRecord.full_name || userRecord.email}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-2"><Label>Notes</Label><Input value={form.notes} onChange={(event) => set('notes', event.target.value)} className="mt-1" placeholder="Internal notes..." /></div>
          </div>
          {saveError && <p className="text-sm text-red-500">{saveError}</p>}
          <div className="flex gap-2 pt-2">
            <Button variant="outline" onClick={() => setFormOpen(false)} className="flex-1">Cancel</Button>
            <Button
              onClick={handleSave}
              disabled={saving || !form.name || !form.email || !form.company || !form.role || !form.company_size || (!editCustomer && !form.template_id)}
              className="flex-1 bg-blue-500 hover:bg-blue-600 text-white gap-2"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {editCustomer ? 'Save Changes' : 'Create & Generate QR'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!qrCustomer} onOpenChange={() => setQrCustomer(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>QR Code – {qrCustomer?.company}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground text-center">{qrCustomer?.name}</p>
          {qrCustomer?.access_token && <>
            <QRCodeDisplay token={qrCustomer.access_token} assessmentId={qrCustomer.assessment_id} size={200} />
            <p className="text-xs text-muted-foreground text-center">Assessment link expires in 48 hours. Issuing another link revokes this one.</p>
          </>}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteCustomer} onOpenChange={(open) => { if (!open && !deleting) setDeleteCustomer(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Customer</AlertDialogTitle>
            <AlertDialogDescription>This permanently deletes <strong>{deleteCustomer?.name}</strong>, all assessments, answers, reports, consultant notes and archived files. Audit records are retained.</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label htmlFor="delete-confirmation">Type the company name to confirm: <strong>{deleteCustomer?.company}</strong></Label>
              <Input id="delete-confirmation" value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value)} disabled={deleting} className="mt-1" />
            </div>
            <div>
              <Label htmlFor="delete-reason">Justification (required, 10-500 characters)</Label>
              <textarea id="delete-reason" value={deleteReason} onChange={(event) => setDeleteReason(event.target.value)} disabled={deleting} className="mt-1 w-full min-h-20 rounded-md border border-input bg-background px-3 py-2 text-sm" />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={(event) => { event.preventDefault(); handleDelete(); }} disabled={deleting || deleteConfirmation !== deleteCustomer?.company || deleteReason.trim().length < 10} className="bg-red-500 hover:bg-red-600">{deleting ? 'Deleting...' : 'Delete permanently'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={bulkOpen} onOpenChange={open => { if (!deleting) setBulkOpen(open); }}><AlertDialogContent className="max-h-[90vh] overflow-y-auto"><AlertDialogHeader><AlertDialogTitle>Eliminar {selectedCustomers.length} cliente(s)</AlertDialogTitle><AlertDialogDescription>Esta ação elimina permanentemente os clientes selecionados e as avaliações, respostas, relatórios, notas e ficheiros arquivados associados. Os registos de auditoria são mantidos.</AlertDialogDescription></AlertDialogHeader><ul className="max-h-40 overflow-auto text-sm">{selectedCustomers.map(customer => <li key={customer.id}>{customer.name} — {customer.company} ({customer.email})</li>)}</ul>{bulkFailures.length > 0 && <ul className="text-red-600 text-sm">{bulkFailures.map(({ customer, message }) => <li key={customer.id}>{customer.name}: {message}</li>)}</ul>}<div><Label htmlFor="bulk-confirm">Escreva ELIMINAR para confirmar</Label><Input id="bulk-confirm" value={deleteConfirmation} onChange={event => setDeleteConfirmation(event.target.value)} disabled={deleting} /></div><div><Label htmlFor="bulk-reason">Justificação (10-500 caracteres)</Label><textarea id="bulk-reason" maxLength={500} value={deleteReason} onChange={event => setDeleteReason(event.target.value)} disabled={deleting} className="w-full min-h-20 rounded-md border border-input bg-background px-3 py-2 text-sm" /></div><AlertDialogFooter><AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel><AlertDialogAction className="bg-red-500 hover:bg-red-600" disabled={deleting || !selectedCustomers.length || deleteConfirmation !== 'ELIMINAR' || deleteReason.trim().length < 10} onClick={event => { event.preventDefault(); handleBulkDelete(); }}>{deleting ? 'A eliminar...' : 'Eliminar permanentemente'}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </div>
  );
}
