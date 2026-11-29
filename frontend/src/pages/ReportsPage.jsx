import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import {
  CalendarDays, ChevronDown, CloudSun, Database, FileBarChart,
  History, Plus, Waves,
} from 'lucide-react'
import DataTable from '../components/ui/DataTable'
import ErrorState from '../components/ui/ErrorState'
import LoadingSpinner from '../components/ui/LoadingSpinner'
import PageHeader from '../components/ui/PageHeader'
import Pagination from '../components/ui/Pagination'
import { useMeasurementTypes } from '../hooks/useSensors'
import { useReports } from '../hooks/useAdministration'
import { useStations } from '../hooks/useStations'
import { extractError } from '../services/api'
import reportService from '../services/reportService'

// Four clear report families. Each card reveals only its own options.
const CATEGORIES = [
  {
    key: 'full',
    label: 'Full report',
    description: 'DENR-style memorandum with tables, trend figures and per-station highs/lows.',
    icon: FileBarChart,
    items: [['quarterly_analysis', 'Full data analysis (Word)']],
  },
  {
    key: 'aws',
    label: 'Weather stations',
    description: 'Rainfall, trends, performance, sensor health and station comparisons.',
    icon: CloudSun,
    items: [
      ['rainfall', 'Rainfall report'],
      ['environmental_trends', 'Environmental trend report'],
      ['station_performance', 'Station performance report'],
      ['sensor_health', 'Sensor health report'],
      ['daily', 'Daily environmental report'],
      ['weekly', 'Weekly environmental report'],
      ['monthly', 'Monthly environmental report'],
      ['multi_station_comparison', 'Multi-station comparison'],
      ['station_comparison', '3-station comparison (trends + highs/lows)'],
    ],
  },
  {
    key: 'awls',
    label: 'Water level station',
    description: 'Water-level station summary and data-quality flags.',
    icon: Waves,
    items: [
      ['station_full', 'Station comprehensive report'],
      ['data_quality', 'Data quality report'],
    ],
  },
  {
    key: 'data',
    label: 'Data & maintenance',
    description: 'Import history and maintenance/calibration records.',
    icon: Database,
    items: [
      ['import_summary', 'Data import summary'],
      ['maintenance_calibration', 'Maintenance and calibration report'],
    ],
  },
]

const REPORT_NOTES = {
  quarterly_analysis: 'Choose a quarter, or switch to a custom date range below.',
  station_full: 'Select NAMNAMA for the AWLS report.',
  station_comparison: 'Pick up to 3 weather stations to compare.',
}

const CURRENT_YEAR = new Date().getFullYear()

function isoDate(value) {
  if (!value) return ''
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString()
}

function quarterRange(year, quarter) {
  const startMonth = (quarter - 1) * 3
  const from = new Date(Date.UTC(year, startMonth, 1))
  const to = new Date(Date.UTC(year, startMonth + 3, 0))
  return {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  }
}

export default function ReportsPage() {
  const queryClient = useQueryClient()
  const [tab, setTab] = useState('generate')
  const [previewOpen, setPreviewOpen] = useState(false)
  const [filters, setFilters] = useState({ search: '', report_type: '', station_id: '' })
  const [page, setPage] = useState(1)
  const [category, setCategory] = useState('full')
  const [reportType, setReportType] = useState('quarterly_analysis')
  const [periodMode, setPeriodMode] = useState('quarter')
  const [reportingYear, setReportingYear] = useState(CURRENT_YEAR)
  const [quarter, setQuarter] = useState(1)
  const [preset, setPreset] = useState('30')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [format, setFormat] = useState('pdf')
  const [stationId, setStationId] = useState('')
  const [selectedTypes, setSelectedTypes] = useState([])
  const [selectedStations, setSelectedStations] = useState([])
  const [showParameters, setShowParameters] = useState(false)
  const [notice, setNotice] = useState('')

  const query = useReports({
    page, per_page: 15,
    ...(filters.search ? { search: filters.search } : {}),
    ...(filters.report_type ? { report_type: filters.report_type } : {}),
    ...(filters.station_id ? { station_id: filters.station_id } : {}),
  })
  const stationsQuery = useStations({ page: 1, per_page: 100 })
  const typesQuery = useMeasurementTypes()
  const stations = stationsQuery.data?.data || []

  const mutation = useMutation({
    mutationFn: (payload) => reportService.generate(payload),
    onSuccess: (report) => {
      queryClient.invalidateQueries({ queryKey: ['reports'] })
      queryClient.invalidateQueries({ queryKey: ['audit-logs'] })
      setNotice(`Report ${report.report_number} generated. Download it from the History tab.`)
    },
  })

  const activeCategory = CATEGORIES.find((item) => item.key === category) || CATEGORIES[0]
  const isFull = reportType === 'quarterly_analysis'
  const isComparison = reportType === 'station_comparison'

  const chooseCategory = (item) => {
    setCategory(item.key)
    setReportType(item.items[0][0])
    setNotice('')
    setTab('generate')
    if (item.key === 'full') setPeriodMode('quarter')
  }

  const applyPreset = (value) => {
    setPreset(value)
    const now = new Date()
    let from = ''
    let to = ''
    if (value === 'q') {
      const range = quarterRange(CURRENT_YEAR, Math.floor(now.getMonth() / 3) + 1)
      from = range.from
      to = range.to
    } else if (value !== 'all' && value !== 'custom') {
      from = new Date(now.getTime() - Number(value) * 86400000).toISOString().slice(0, 10)
      to = now.toISOString().slice(0, 10)
    }
    setDateFrom(from)
    setDateTo(to)
  }

  const buildPayload = () => {
    const useQuarter = isFull && periodMode === 'quarter'
    let from = dateFrom
    let to = dateTo
    if (useQuarter) {
      const range = quarterRange(Number(reportingYear), Number(quarter))
      from = range.from
      to = range.to
    }
    return {
      report_type: reportType,
      station_id: stationId ? Number(stationId) : null,
      date_from: from ? isoDate(from) : null,
      date_to: to ? isoDate(to) : null,
      file_format: isFull ? 'docx' : format,
      measurement_type_ids: selectedTypes.map(Number),
      station_ids: selectedStations.map(Number),
      reporting_year: Number(reportingYear),
      quarter: Number(quarter),
    }
  }

  const generate = (event) => {
    event.preventDefault()
    mutation.mutate(buildPayload())
  }
  const previewPayload = previewOpen ? buildPayload() : null

  const columns = [
    {
      key: 'regen', label: '',
      render: (row) => (
        <button type="button" className="text-brand-600 hover:underline"
          title="Reuse these settings"
          onClick={() => {
            setCategory(row.report_type === 'quarterly_analysis' ? 'full' : 'aws')
            setReportType(row.report_type)
            setFormat(row.file_format === 'docx' ? 'docx' : row.file_format)
            setTab('generate')
          }}>
          Reuse
        </button>
      ),
    },
    { key: 'number', label: 'Report', render: (row) => <span className="font-medium">{row.report_number}</span> },
    { key: 'title', label: 'Title', render: (row) => row.title },
    { key: 'station', label: 'Station', render: (row) => row.station_name || 'All stations' },
    { key: 'generated', label: 'Generated', render: (row) => new Date(row.generated_at).toLocaleString() },
    { key: 'format', label: 'Format', render: (row) => row.file_format.toUpperCase() },
    {
      key: 'download', label: 'Download',
      render: (row) => (
        <button type="button" className="text-xs font-medium text-brand-600 hover:underline"
          onClick={() => reportService.download(row.id, row.file_name).catch((error) => setNotice(extractError(error)))}>
          Download {row.file_format.toUpperCase()}
        </button>
      ),
    },
  ]

  return (
    <div>
      <PageHeader title="Reports" description="Generate PDF, Excel and Word reports from stored monitoring data." />

      {notice && (
        <div className="mb-4 rounded-md border border-green-200 bg-green-50 px-4 py-2 text-sm text-green-800">
          {notice}
        </div>
      )}

      <div className="mb-4 flex gap-2 border-b border-slate-200">
        <button type="button" onClick={() => setTab('generate')}
          className={`flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium ${
            tab === 'generate' ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500'
          }`}>
          <Plus size={16} /> Generate
        </button>
        <button type="button" onClick={() => setTab('history')}
          className={`flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium ${
            tab === 'history' ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500'
          }`}>
          <History size={16} /> History
        </button>
      </div>

      {tab === 'generate' ? (
        <>
          {/* 1. Choose a report family */}
          <section className="card mb-4 p-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">1 · What do you need?</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {CATEGORIES.map((item) => {
                const Icon = item.icon
                const active = category === item.key
                return (
                  <button key={item.key} type="button" onClick={() => chooseCategory(item)}
                    className={`rounded-lg border p-4 text-left transition ${
                      active ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-slate-200 hover:border-brand-300'
                    }`}>
                    <Icon size={20} className={active ? 'text-brand-700' : 'text-slate-500'} />
                    <p className="mt-2 text-sm font-semibold text-slate-900">{item.label}</p>
                    <p className="mt-1 text-xs leading-snug text-slate-500">{item.description}</p>
                  </button>
                )
              })}
            </div>
          </section>

          {/* 2. Options for the chosen family */}
          <section className="card p-5">
            <h2 className="mb-4 text-sm font-semibold text-slate-900">2 · Set the options</h2>
            <form onSubmit={generate} className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="label">Report</label>
                  <select className="input" value={reportType}
                    onChange={(event) => { setReportType(event.target.value); setNotice('') }}>
                    {activeCategory.items.map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                  {REPORT_NOTES[reportType] && (
                    <p className="mt-1 text-xs text-slate-500">{REPORT_NOTES[reportType]}</p>
                  )}
                </div>

                {!isComparison && (
                  <div>
                    <label className="label">Station</label>
                    <select className="input" value={stationId} onChange={(event) => setStationId(event.target.value)}>
                      <option value="">All stations</option>
                      {stations.map((station) => (
                        <option key={station.id} value={station.id}>
                          {station.name} ({station.station_code})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {!isFull && (
                  <div>
                    <label className="label">Format</label>
                    <div className="flex gap-2">
                      {[['pdf', 'PDF'], ['xlsx', 'Excel'], ['docx', 'Word']].map(([value, label]) => (
                        <button key={value} type="button" onClick={() => setFormat(value)}
                          className={`flex-1 rounded-md border px-2 py-2 text-xs font-medium transition ${
                            format === value ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-600'
                          }`}>
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Period: quarter or date range */}
              {isFull ? (
                <div className="rounded-md border border-slate-200 bg-slate-50 p-4">
                  <div className="mb-3 flex gap-2">
                    {[['quarter', 'By quarter'], ['range', 'By date range']].map(([value, label]) => (
                      <button key={value} type="button" onClick={() => setPeriodMode(value)}
                        className={`rounded-md border px-3 py-1.5 text-xs font-medium ${
                          periodMode === value ? 'border-brand-500 bg-white text-brand-700' : 'border-transparent text-slate-500'
                        }`}>
                        {label}
                      </button>
                    ))}
                  </div>
                  {periodMode === 'quarter' ? (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label className="label">Year</label>
                        <select className="input" value={reportingYear}
                          onChange={(event) => setReportingYear(Number(event.target.value))}>
                          {[CURRENT_YEAR, CURRENT_YEAR - 1, CURRENT_YEAR - 2, CURRENT_YEAR - 3].map((year) => (
                            <option key={year} value={year}>{year}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="label">Quarter</label>
                        <select className="input" value={quarter}
                          onChange={(event) => setQuarter(Number(event.target.value))}>
                          {[1, 2, 3, 4].map((value) => <option key={value} value={value}>Q{value}</option>)}
                        </select>
                      </div>
                    </div>
                  ) : (
                    <DateFields dateFrom={dateFrom} dateTo={dateTo}
                      setDateFrom={setDateFrom} setDateTo={setDateTo}
                      preset={preset} applyPreset={applyPreset} />
                  )}
                </div>
              ) : (
                <DateFields dateFrom={dateFrom} dateTo={dateTo}
                  setDateFrom={setDateFrom} setDateTo={setDateTo}
                  preset={preset} applyPreset={applyPreset} />
              )}

              {/* Comparison stations */}
              {isComparison && (
                <div>
                  <p className="label">Stations to compare (up to 3)</p>
                  <div className="flex flex-wrap gap-2">
                    {stations.map((station) => (
                      <label key={station.id} className="flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-xs">
                        <input type="checkbox" checked={selectedStations.includes(station.id)}
                          onChange={() => setSelectedStations((current) =>
                            current.includes(station.id)
                              ? current.filter((id) => id !== station.id)
                              : current.length < 3 ? [...current, station.id] : current,
                          )} />
                        {station.name} <span className="text-slate-400">({station.station_code})</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Optional parameters, collapsed by default */}
              {!isFull && (
                <div className="border-t border-slate-200 pt-4">
                  <button type="button" className="flex items-center gap-2 text-xs font-medium text-slate-600"
                    onClick={() => setShowParameters((value) => !value)}>
                    <ChevronDown size={14} className={showParameters ? 'rotate-180' : ''} />
                    Parameters ({selectedTypes.length ? `${selectedTypes.length} selected` : 'all'})
                  </button>
                  {showParameters && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {(typesQuery.data || []).map((type) => (
                        <label key={type.id} className="flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-xs">
                          <input type="checkbox" checked={selectedTypes.includes(type.id)}
                            onChange={() => setSelectedTypes((current) =>
                              current.includes(type.id)
                                ? current.filter((item) => item !== type.id)
                                : [...current, type.id],
                            )} />
                          {type.name}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button type="button" className="btn-secondary" onClick={() => setPreviewOpen(true)}>
                  Preview
                </button>
                <button type="submit" className="btn-primary" disabled={mutation.isPending}>
                  {mutation.isPending ? 'Generating…' : 'Generate report'}
                </button>
              </div>
              {mutation.isError && <p className="text-sm text-red-600">{extractError(mutation.error)}</p>}
            </form>
          </section>
        </>
      ) : (
        <>
          <div className="card mb-4 flex flex-wrap gap-3 p-4">
            <div className="min-w-56 flex-1">
              <label className="label">Search</label>
              <input className="input" placeholder="Report number or title"
                value={filters.search}
                onChange={(event) => { setFilters({ ...filters, search: event.target.value }); setPage(1) }} />
            </div>
            <div className="min-w-56 flex-1">
              <label className="label">Report type</label>
              <select className="input" value={filters.report_type}
                onChange={(event) => { setFilters({ ...filters, report_type: event.target.value }); setPage(1) }}>
                <option value="">All types</option>
                {CATEGORIES.flatMap((group) => group.items).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
            <div className="min-w-56 flex-1">
              <label className="label">Station</label>
              <select className="input" value={filters.station_id}
                onChange={(event) => { setFilters({ ...filters, station_id: event.target.value }); setPage(1) }}>
                <option value="">All stations</option>
                {stations.map((station) => (
                  <option key={station.id} value={station.id}>{station.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="card overflow-hidden">
            <div className="border-b border-slate-200 px-4 py-3">
              <h2 className="text-sm font-semibold text-slate-900">Generation history</h2>
            </div>
            {query.isLoading ? <LoadingSpinner /> : query.isError ? (
              <ErrorState message={extractError(query.error)} onRetry={query.refetch} />
            ) : (
              <>
                <DataTable rows={query.data?.data || []} columns={columns} emptyMessage="No reports match these filters." />
                <Pagination meta={query.data?.meta} onPageChange={setPage} />
              </>
            )}
          </div>
        </>
      )}

      {previewOpen && previewPayload && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setPreviewOpen(false)} />
          <div className="relative w-full max-w-lg rounded-lg bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Report preview</h2>
              <button type="button" className="text-slate-400 hover:text-slate-700" onClick={() => setPreviewOpen(false)}>✕</button>
            </div>
            <p className="mt-1 text-xs text-slate-500">Check the details before generating.</p>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Report</dt>
                <dd className="text-right font-medium text-slate-800">{activeCategory.items.find(([v]) => v === reportType)?.[1] || reportType}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Station</dt>
                <dd className="text-right font-medium text-slate-800">
                  {previewPayload.station_id
                    ? stations.find((s) => s.id === previewPayload.station_id)?.name
                    : isComparison
                      ? `${previewPayload.station_ids.length} selected: ${previewPayload.station_ids.map((id) => stations.find((s) => s.id === id)?.name).join(', ')}`
                      : 'All stations'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Period</dt>
                <dd className="text-right font-medium text-slate-800">
                  {previewPayload.date_from
                    ? `${previewPayload.date_from.slice(0, 10)} → ${previewPayload.date_to?.slice(0, 10) || 'ongoing'}`
                    : isFull ? `Q${quarter} ${reportingYear}` : 'Default period'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Parameters</dt>
                <dd className="text-right font-medium text-slate-800">
                  {previewPayload.measurement_type_ids.length
                    ? `${previewPayload.measurement_type_ids.length} selected`
                    : 'All parameters'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Format</dt>
                <dd className="text-right font-medium text-slate-800 uppercase">{previewPayload.file_format}</dd>
              </div>
            </dl>
            <p className="mt-4 rounded border border-brand-100 bg-brand-50 p-3 text-xs text-brand-800">
              Every report includes a data-quality statement, statistical summaries and figures computed from stored measurements.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setPreviewOpen(false)}>Back</button>
              <button type="button" className="btn-primary" disabled={mutation.isPending}
                onClick={() => { setPreviewOpen(false); mutation.mutate(previewPayload) }}>
                Generate
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function DateFields({ dateFrom, dateTo, setDateFrom, setDateTo, preset, applyPreset }) {
  const presets = [
    ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['q', 'This quarter'], ['all', 'All dates'], ['custom', 'Custom'],
  ]
  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <CalendarDays size={16} className="text-slate-400" />
        <span className="label mb-0">Period</span>
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        {presets.map(([value, label]) => (
          <button key={value} type="button" onClick={() => applyPreset(value)}
            className={`rounded-full border px-3 py-1 text-xs font-medium ${
              preset === value ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-600'
            }`}>
            {label}
          </button>
        ))}
      </div>
      {preset === 'custom' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label">Date from</label>
            <input className="input" type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} />
          </div>
          <div>
            <label className="label">Date to</label>
            <input className="input" type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
          </div>
        </div>
      )}
    </div>
  )
}
