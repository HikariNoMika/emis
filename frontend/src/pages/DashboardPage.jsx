import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Clock3,
  Database,
  HelpCircle,
  MapPin,
  Radio,
  ShieldCheck,
  Wifi,
} from 'lucide-react'
import TrendChart from '../components/charts/TrendChart'
import ErrorState from '../components/ui/ErrorState'
import LoadingSpinner from '../components/ui/LoadingSpinner'
import PageHeader from '../components/ui/PageHeader'
import SearchableSelect from '../components/ui/SearchableSelect'
import SummaryCard from '../components/ui/SummaryCard'
import {
  useDashboardSummary,
  useDataProgress,
} from '../hooks/useDashboard'
import { useTrends } from '../hooks/useMeasurements'
import { useMeasurementTypes } from '../hooks/useSensors'
import { useStations } from '../hooks/useStations'

function formatDateTime(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

export default function DashboardPage() {
  const summary = useDashboardSummary()

  // Data-processing progress for the current year.
  const currentYear = new Date().getFullYear()
  const [progressYear, setProgressYear] = useState(currentYear)
  const dataProgress = useDataProgress(progressYear)

  // Chart controls. Values are always fetched from the API.
  const [chartStation, setChartStation] = useState('')
  const [interval, setInterval] = useState(60)
  const [rangeMode, setRangeMode] = useState('year')
  const [chartYear, setChartYear] = useState(currentYear)
  const [chartQuarter, setChartQuarter] = useState(1)
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [extraTypeIds, setExtraTypeIds] = useState([])
  const typesQuery = useMeasurementTypes()
  const stationsQuery = useStations({ page: 1, per_page: 100 })

  const chartCodes = [
    'air_temperature', 'relative_humidity', 'wind_speed', 'rainfall',
    'solar_radiation', 'soil_water_content', 'battery_percentage',
  ]
  const defaultChartTypes = (typesQuery.data || []).filter((type) => chartCodes.includes(type.code))
  const extraChartTypes = (typesQuery.data || []).filter((type) => extraTypeIds.includes(type.id))
  const chartTypes = [...defaultChartTypes, ...extraChartTypes].filter(
    (type, index, all) => all.findIndex((item) => item.id === type.id) === index,
  )
  const parameterGroups = [...new Set((typesQuery.data || []).map((type) => type.category))]
    .map((category) => ({
      label: category,
      options: (typesQuery.data || [])
        .filter((type) => type.category === category && !chartTypes.some((selected) => selected.id === type.id))
        .map((type) => ({ value: type.id, label: type.name, description: type.unit })),
    }))
    .filter((group) => group.options.length > 0)
  const selectedStationId = chartStation || stationsQuery.data?.data?.[0]?.id
  // Default (no selection) = the whole current year.
  const chartRange = useMemo(() => {
    if (rangeMode === 'quarter') {
      const startMonth = (chartQuarter - 1) * 3
      return {
        from: new Date(Date.UTC(chartYear, startMonth, 1)).toISOString(),
        to: new Date(Date.UTC(chartYear, startMonth + 3, 1)).toISOString(),
      }
    }
    if (rangeMode === 'custom' && customFrom) {
      return {
        from: new Date(`${customFrom}T00:00:00`).toISOString(),
        ...(customTo ? { to: new Date(`${customTo}T23:59:59`).toISOString() } : {}),
      }
    }
    return {
      from: new Date(Date.UTC(chartYear, 0, 1)).toISOString(),
      to: new Date(Date.UTC(chartYear + 1, 0, 1)).toISOString(),
    }
  }, [rangeMode, chartYear, chartQuarter, customFrom, customTo])
  const trendsQuery = useTrends({
    station_id: selectedStationId,
    measurement_type_ids: chartTypes.map((type) => type.id),
    interval_minutes: interval,
    date_from: chartRange.from,
    ...(chartRange.to ? { date_to: chartRange.to } : {}),
  })
  // Hide parameters that have no readings for the selected station and range.
  const visibleCharts = (trendsQuery.data || []).filter(
    (series) => series.points.length > 0,
  )

  const data = summary.data
  const isLoading = summary.isLoading

  return (
    <div>
      <PageHeader
        title="Monitoring Dashboard"
        description="Live overview of stations, sensors, environmental conditions and data quality."
        actions={
          <button type="button" className="btn-secondary" onClick={() => summary.refetch()}>
            Refresh data
          </button>
        }
      />

      {summary.isError ? (
        <ErrorState
          message={summary.error?.message || 'Cannot reach the API.'}
          onRetry={() => summary.refetch()}
        />
      ) : isLoading ? (
        <LoadingSpinner label="Loading dashboard summary…" />
      ) : (
        <>
          {/* A. Summary cards — every value comes from /dashboard/summary */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <SummaryCard label="Total stations" value={data?.total_stations} icon={MapPin} />
            <SummaryCard label="Online" value={data?.online_stations} tone="green" icon={Wifi} />
            <SummaryCard label="Delayed" value={data?.delayed_stations} tone="amber" icon={Clock3} />
            <SummaryCard label="Offline" value={data?.offline_stations} tone="red" icon={Radio} />
            <SummaryCard
              label="Unknown"
              value={data?.unknown_stations}
              tone="slate"
              icon={HelpCircle}
            />
            <SummaryCard
              label="Under maintenance"
              value={data?.maintenance_stations}
              tone="blue"
              icon={ShieldCheck}
            />
            <SummaryCard label="Registered sensors" value={data?.total_sensors} icon={Radio} />
            <SummaryCard label="Active alerts" value={data?.active_alerts} tone="red" icon={AlertTriangle} />
            <SummaryCard
              label="Quality warnings"
              value={data?.data_quality_warnings}
              tone="amber"
              icon={ShieldCheck}
              hint="Distinct open issues (station × parameter × rule)"
            />
            <SummaryCard
              label="Latest import"
              value={
                data?.latest_import_at
                  ? new Date(data.latest_import_at).toLocaleDateString()
                  : 'Never'
              }
              hint={data?.latest_import_at ? formatDateTime(data.latest_import_at) : 'No files imported yet'}
              tone="slate"
              icon={Database}
            />
          </section>

          {/* B. Data processing progress */}
          <div className="mt-6">
            <section className="card p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Data Processing Progress</h2>
                  <p className="text-xs text-slate-500">
                    Each quarter with readings contributes 25% for {progressYear}.
                  </p>
                </div>
                <select
                  className="input w-24 text-xs"
                  value={progressYear}
                  onChange={(event) => setProgressYear(Number(event.target.value))}
                  aria-label="Progress year"
                >
                  {[currentYear, currentYear - 1, currentYear - 2].map((year) => (
                    <option key={year} value={year}>{year}</option>
                  ))}
                </select>
              </div>
              {dataProgress.isLoading ? (
                <LoadingSpinner label="Loading progress…" />
              ) : dataProgress.isError ? (
                <ErrorState message="Could not load progress." onRetry={dataProgress.refetch} />
              ) : (
                <>
                  <div className="mb-3 flex items-center gap-4">
                    <div className="text-3xl font-semibold text-brand-700">
                      {dataProgress.data?.percent ?? 0}%
                    </div>
                    <div className="flex-1">
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-brand-600 transition-all"
                          style={{ width: `${dataProgress.data?.percent ?? 0}%` }}
                        />
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {dataProgress.data?.quarters_complete ?? 0} of 4 quarters with data
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {(dataProgress.data?.quarters || []).map((q) => (
                      <div
                        key={q.quarter}
                        className={`rounded border px-2 py-2 text-center ${
                          q.has_data
                            ? 'border-green-200 bg-green-50'
                            : 'border-slate-200 bg-slate-50'
                        }`}
                      >
                        <p className="text-xs font-semibold text-slate-700">{q.label}</p>
                        <p className="mt-1 text-xs text-slate-500">
                          {q.has_data ? `+${q.contribution_percent}%` : 'No data'}
                        </p>
                        <p className="mt-0.5 text-[10px] text-slate-400">
                          {q.readings.toLocaleString()} readings
                        </p>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>

          </div>

          {/* C. Environmental trend charts */}
          <section className="card mt-6 p-4">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Environmental Trends</h2>
                <p className="text-xs text-slate-500">Chart data is aggregated by the backend from stored measurements.</p>
                {/* Parameter picker + selected parameters live under the title. */}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <div className="w-48">
                    <SearchableSelect
                      value=""
                      onChange={(value) => {
                        const id = Number(value)
                        setExtraTypeIds((current) => current.includes(id) ? current : [...current, id])
                      }}
                      placeholder="+ Add parameter"
                      groups={parameterGroups}
                    />
                  </div>
                  {extraChartTypes.map((type) => (
                    <button key={type.id} type="button"
                      onClick={() => setExtraTypeIds((current) => current.filter((id) => id !== type.id))}
                      className="badge bg-brand-50 text-brand-700 hover:bg-brand-100">
                      {type.name} ×
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <div className="w-44">
                  <SearchableSelect
                    value={chartStation}
                    onChange={(value) => setChartStation(String(value))}
                    placeholder="First available station"
                    groups={[{
                      label: 'Stations',
                      options: (stationsQuery.data?.data || []).map((station) => ({
                        value: station.id,
                        label: station.name,
                        description: station.station_code,
                      })),
                    }]}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select className="input-compact" value={rangeMode}
                    onChange={(event) => setRangeMode(event.target.value)}
                    aria-label="Date range mode"
                    title="Date range mode"
                  >
                    <option value="year">Whole year</option>
                    <option value="quarter">By quarter</option>
                    <option value="custom">Date range</option>
                  </select>
                  {rangeMode === 'year' && (
                    <select className="input-compact" value={chartYear}
                      onChange={(event) => setChartYear(Number(event.target.value))} aria-label="Year">
                      {[currentYear, currentYear - 1, currentYear - 2, currentYear - 3].map((year) => (
                        <option key={year} value={year}>{year}</option>
                      ))}
                    </select>
                  )}
                  {rangeMode === 'quarter' && (
                    <>
                      <select className="input-compact" value={chartYear}
                        onChange={(event) => setChartYear(Number(event.target.value))} aria-label="Year">
                        {[currentYear, currentYear - 1, currentYear - 2, currentYear - 3].map((year) => (
                          <option key={year} value={year}>{year}</option>
                        ))}
                      </select>
                      <select className="input-compact" value={chartQuarter}
                        onChange={(event) => setChartQuarter(Number(event.target.value))} aria-label="Quarter">
                        {[1, 2, 3, 4].map((value) => <option key={value} value={value}>Q{value}</option>)}
                      </select>
                    </>
                  )}
                  {rangeMode === 'custom' && (
                    <>
                      <input type="date" className="input-compact" value={customFrom}
                        onChange={(event) => setCustomFrom(event.target.value)} title="From" aria-label="From date" />
                      <input type="date" className="input-compact" value={customTo}
                        onChange={(event) => setCustomTo(event.target.value)} title="To" aria-label="To date" />
                    </>
                  )}
                </div>
                <div className="w-36">
                  <SearchableSelect
                    value={interval}
                    onChange={(value) => setInterval(Number(value))}
                    placeholder="Aggregation interval"
                    groups={[{
                      label: 'Time interval',
                      options: [
                        { value: 15, label: '15 minutes' },
                        { value: 60, label: 'Hourly' },
                        { value: 1440, label: 'Daily' },
                      ],
                    }]}
                  />
                </div>
              </div>
            </div>

            {trendsQuery.isLoading ? (
              <LoadingSpinner label="Loading trends…" />
            ) : trendsQuery.isError ? (
              <ErrorState message="Could not load chart data." onRetry={trendsQuery.refetch} />
            ) : visibleCharts.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 px-4 py-10 text-center">
                <p className="text-sm font-medium text-slate-700">
                  No measurements for this station and date range
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Try a different year or quarter, choose another station, or import more data.
                </p>
              </div>
            ) : (
              <>
                <p className="mb-3 text-xs text-slate-500">
                  Showing {visibleCharts.length} parameter{visibleCharts.length === 1 ? '' : 's'} with data.
                  {' '}Charts without readings are hidden.
                </p>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {visibleCharts.map((series) => (
                    <div key={series.measurement_type_id} className="rounded border border-slate-200 p-2">
                      <TrendChart title={series.name} unit={series.unit} series={[series]} height={220} />
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>

        </>
      )}
    </div>
  )
}
