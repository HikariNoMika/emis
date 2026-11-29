import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import DataTable from '../components/ui/DataTable'
import ErrorState from '../components/ui/ErrorState'
import LoadingSpinner from '../components/ui/LoadingSpinner'
import PageHeader from '../components/ui/PageHeader'
import Pagination from '../components/ui/Pagination'
import { useBranchReports } from '../hooks/useAdministration'
import { extractError } from '../services/api'
import branchReportService from '../services/branchReportService'

export default function BranchReportsPage() {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [filter, setFilter] = useState('')
  const [open, setOpen] = useState(false)
  const [deleting, setDeleting] = useState(null)
  const [notice, setNotice] = useState('')
  const [form, setForm] = useState({ title: '', branch_name: '', report_date: '', notes: '' })
  const [file, setFile] = useState(null)

  const query = useBranchReports({ page, per_page: 15, branch_name: filter })
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['branch-reports'] })

  const uploadMutation = useMutation({
    mutationFn: (formData) => branchReportService.upload(formData),
    onSuccess: (report) => {
      invalidate()
      setOpen(false)
      setFile(null)
      setForm({ title: '', branch_name: '', report_date: '', notes: '' })
      setNotice(`Stored "${report.title}" from ${report.branch_name}.`)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id) => branchReportService.remove(id),
    onSuccess: () => { invalidate(); setDeleting(null); setNotice('Branch report deleted.') },
  })

  const submit = (event) => {
    event.preventDefault()
    const formData = new FormData()
    formData.append('file', file)
    formData.append('title', form.title)
    formData.append('branch_name', form.branch_name)
    if (form.report_date) formData.append('report_date', form.report_date)
    if (form.notes) formData.append('notes', form.notes)
    uploadMutation.mutate(formData)
  }

  const columns = [
    { key: 'title', label: 'Report', render: (row) => <span className="font-medium">{row.title}</span> },
    { key: 'branch', label: 'Branch', render: (row) => row.branch_name },
    { key: 'date', label: 'Report date', render: (row) => row.report_date || '—' },
    { key: 'size', label: 'Size', render: (row) => row.file_size_bytes ? `${(row.file_size_bytes / 1024 / 1024).toFixed(1)} MB` : '—' },
    { key: 'uploaded', label: 'Uploaded', render: (row) => new Date(row.uploaded_at).toLocaleString() },
    {
      key: 'download', label: 'Download',
      render: (row) => (
        <button type="button" className="text-xs font-medium text-brand-600 hover:underline"
          onClick={() => branchReportService.download(row.id, row.file_name).catch((e) => setNotice(extractError(e)))}>
          Download PDF
        </button>
      ),
    },
    {
      key: 'delete', label: '',
      render: (row) => (
        <button type="button" className="text-xs text-red-600 hover:underline"
          onClick={() => setDeleting(row)}>Delete</button>
      ),
    },
  ]

  return (
    <div>
      <PageHeader
        title="Branch Reports"
        description="Store, list and download PDF reports received from other branches."
        actions={
          <button type="button" className="btn-primary" onClick={() => { setNotice(''); setOpen(true) }}>
            + Upload PDF
          </button>
        }
      />

      {notice && (
        <div className="mb-4 rounded-md border border-green-200 bg-green-50 px-4 py-2 text-sm text-green-800">
          {notice}
        </div>
      )}

      <section className="card mb-4 p-4">
        <label className="label" htmlFor="branch-filter">Filter by branch</label>
        <input
          id="branch-filter"
          className="input sm:w-80"
          placeholder="e.g. Cotabato, Sultan Kudarat…"
          value={filter}
          onChange={(event) => { setFilter(event.target.value); setPage(1) }}
        />
        <p className="mt-2 text-xs text-slate-500">
          Only PDF files are accepted. Each file is stored once — re-uploading the same PDF is skipped.
        </p>
      </section>

      <div className="card overflow-hidden">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Stored PDF reports</h2>
        </div>
        {query.isLoading ? <LoadingSpinner /> : query.isError ? (
          <ErrorState message={extractError(query.error)} onRetry={query.refetch} />
        ) : (
          <>
            <DataTable rows={query.data?.data || []} columns={columns} keyField="id" emptyMessage="No branch reports uploaded yet." />
            <Pagination meta={query.data?.meta} onPageChange={setPage} />
          </>
        )}
      </div>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setOpen(false)} />
          <form onSubmit={submit} className="relative w-full max-w-lg space-y-4 rounded-lg bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Upload branch PDF</h2>
              <button type="button" className="text-slate-400 hover:text-slate-700" onClick={() => setOpen(false)}>✕</button>
            </div>
            <div>
              <label className="label">PDF file</label>
              <input type="file" accept=".pdf" className="input"
                onChange={(event) => setFile(event.target.files?.[0] || null)} />
            </div>
            <div>
              <label className="label">Report title</label>
              <input className="input" required value={form.title}
                onChange={(event) => setForm({ ...form, title: event.target.value })} />
            </div>
            <div>
              <label className="label">Branch name</label>
              <input className="input" required value={form.branch_name}
                onChange={(event) => setForm({ ...form, branch_name: event.target.value })} />
            </div>
            <div>
              <label className="label">Report date (optional)</label>
              <input type="date" className="input" value={form.report_date}
                onChange={(event) => setForm({ ...form, report_date: event.target.value })} />
            </div>
            <div>
              <label className="label">Notes (optional)</label>
              <textarea rows="2" className="input" value={form.notes}
                onChange={(event) => setForm({ ...form, notes: event.target.value })} />
            </div>
            {uploadMutation.isError && <p className="text-sm text-red-600">{extractError(uploadMutation.error)}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={!file || uploadMutation.isPending}>
                {uploadMutation.isPending ? 'Uploading…' : 'Upload'}
              </button>
            </div>
          </form>
        </div>
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete branch report?"
          message={`This will permanently remove "${deleting.title}" and its PDF file.`}
          confirmLabel="Delete"
          onCancel={() => setDeleting(null)}
          onConfirm={() => deleteMutation.mutate(deleting.id)}
          isWorking={deleteMutation.isPending}
        />
      )}
    </div>
  )
}
