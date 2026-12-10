export default function Pagination({ page, pageSize, total, onPageChange, onPageSizeChange, pageSizeOptions = [25, 50, 100] }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return <div className="flex flex-wrap items-center justify-end gap-3 text-sm text-white/70 py-3">
    <span>{total} registo(s)</span><label>Por página <select className="bg-[#152233] border border-white/10 rounded p-1" value={pageSize} onChange={event => onPageSizeChange(Number(event.target.value))}>{pageSizeOptions.map(size => <option key={size} value={size}>{size}</option>)}</select></label>
    <button className="px-2 py-1 border border-white/20 rounded disabled:opacity-30" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Anterior</button><span>Página {page} de {pages}</span><button className="px-2 py-1 border border-white/20 rounded disabled:opacity-30" disabled={page >= pages} onClick={() => onPageChange(page + 1)}>Próxima</button>
  </div>;
}
