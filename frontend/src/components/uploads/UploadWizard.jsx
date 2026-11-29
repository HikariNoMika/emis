import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileSpreadsheet, MapPin } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import ErrorState from '../ui/ErrorState'
import ImportProgressBar from '../ui/ImportProgressBar'
import LoadingSpinner from '../ui/LoadingSpinner'
import Modal from '../ui/Modal'
import SearchableSelect from '../ui/SearchableSelect'
import { useImportProgress } from '../../hooks/useImports'
import { useStations } from '../../hooks/useStations'
import { extractError } from '../../services/api'
import importService from '../../services/importService'
import stationService from '../../services/stationService'
import { STATION_TYPES, stationTypeLabel } from '../../utils/stations'

const STEP_LABELS = ['Choose station', 'Choose file', 'Review & import']

function normalizeCode(value) {
  return (value || '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

/**
 * One guided import flow, reused by Data Management, every station page and
 * the AWS "missing station" link. The key safety feature is step 3: it shows
 * the station recovered from the file next to the one you picked, and blocks
 * the import when they disagree until you explicitly override.
 */
export default function UploadWizard({
  initialStationId,
  siteName,
  onClose,
  onComplete,
}) {
  const queryClient = useQueryClient()
  const stationsQuery = useStations({ page: 1, per_page: 100 })
  const stations = stationsQuery.data?.data || []

  const [step, setStep] = useState(initialStationId ? 2 : 1)
  const [selectedId, setSelectedId] = useState(
    initialStationId ? String(initialStationId) : '',
  )
  const [file, setFile] = useState(null)
  const [batch, setBatch] = useState(null)
  const [preview, setPreview] = useState(null)
  const [activeBatchId, setActiveBatchId] = useState(null)
  const [override, setOverride] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const progressQuery = useImportProgress(activeBatchId, Boolean(activeBatchId))

  const selected = stations.find((s) => String(s.id) === String(selectedId))
  const stationGroups = useMemo(() => {
    const groups = STATION_TYPES.map((type) => ({
      label: type.label,
      options: stations
        .filter((s) => (s.station_type || 'AWS') === type.value)
        .map((s) => ({
          value: s.id,
          label: s.name,
          description: s.station_code,
        })),
    })).filter((group) => group.options.length > 0)

    const specials = []
    if (siteName) {
      specials.push({
        value: 'new',
        label: `Create new: ${siteName}`,
        description: 'from the site name',
      })
    }
    specials.push({
      value: '',
      label: 'Auto-detect from file',
      description: 'uses the workbook Metadata sheet',
    })
    return [{ label: 'Choose how to assign this file', options: specials }, ...groups]
  }, [stations, siteName])

  const detected = preview?.detected_station
  const mismatch = Boolean(
    detected?.code && selected?.station_code &&
    normalizeCode(detected.code) !== normalizeCode(selected.station_code),
  )

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ['imports'] })
    queryClient.invalidateQueries({ queryKey: ['stations'] })
    queryClient.invalidateQueries({ queryKey: ['measurements'] })
    queryClient.invalidateQueries({ queryKey: ['dashboard'] })
  }

  async function inspect() {
    if (!file) return
    setBusy(true)
    setError('')
    try {
      let targetId = selectedId
      // The AWS "missing station" path creates the station before inspecting.
      if (selectedId === 'new') {
        const created = await stationService.create({
          station_code:
            siteName.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 50) || 'AWSSTATION',
          name: siteName,
          timezone: 'Asia/Manila',
          measurement_interval_seconds: 900,
          operational_status: 'UNKNOWN',
          station_type: 'AWS',
        })
        targetId = String(created.id)
        setSelectedId(targetId)
        invalidate()
      }

      const formData = new FormData()
      formData.append('file', file)
      if (targetId) formData.append('station_id', targetId)
      const chosen = stations.find((s) => String(s.id) === String(targetId))
      formData.append('station_type', chosen?.station_type || 'AWS')

      const created = await importService.upload(formData)
      setBatch(created)
      const data = await importService.preview(created.id)
      setPreview(data)
      // The backend may have assigned a station during inspection.
      if (!targetId && data.station?.id) {
        setSelectedId(String(data.station.id))
      }
      setStep(3)
      invalidate()
    } catch (err) {
      setError(extractError(err))
    } finally {
      setBusy(false)
    }
  }

  async function runImport() {
    if (!batch) return
    setBusy(true)
    setError('')
    setActiveBatchId(batch.id)
    try {
      const result = await importService.process(batch.id)
      invalidate()
      onComplete?.(result, selected)
    } catch (err) {
      setError(extractError(err))
      setActiveBatchId(null)
    } finally {
      setBusy(false)
    }
  }

  if (stationsQuery.isLoading) return <LoadingSpinner label="Loading stations…" />
  if (stationsQuery.isError) {
    return (
      <Modal title="Upload data" onClose={onClose}>
        <ErrorState
          message={extractError(stationsQuery.error)}
          onRetry={stationsQuery.refetch}
        />
      </Modal>
    )
  }

  return (
    <Modal
      wide
      title="Upload monitoring data"
      description="Three quick steps: pick the station, pick the file, then review before importing."
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <button
            type="button"
            className="btn-secondary"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          {step === 1 && (
            <button
              type="button"
              className="btn-primary"
              disabled={!selectedId && !siteName}
              onClick={() => setStep(2)}
            >
              Continue
            </button>
          )}
          {step === 2 && (
            <>
              <button type="button" className="btn-secondary" onClick={() => setStep(1)} disabled={busy}>
                Back
              </button>
              <button type="button" className="btn-primary" disabled={!file || busy} onClick={inspect}>
                {busy ? 'Inspecting…' : 'Inspect file'}
              </button>
            </>
          )}
          {step === 3 && (
            <>
              <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
                Discard
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={busy || (mismatch && !override)}
                onClick={runImport}
              >
                {busy ? 'Importing…' : `Import into ${selected?.name || 'station'}`}
              </button>
            </>
          )}
        </>
      }
    >
      <div className="mb-5 flex items-center gap-2 text-xs">
        {STEP_LABELS.map((label, index) => (
          <div key={label} className="flex flex-1 items-center gap-2">
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                step === index + 1
                  ? 'bg-brand-600 text-white'
                  : step > index + 1
                    ? 'bg-brand-100 text-brand-700'
                    : 'bg-slate-100 text-slate-400'
              }`}
            >
              {step > index + 1 ? <CheckCircle2 size={14} /> : index + 1}
            </span>
            <span className={step === index + 1 ? 'font-medium text-slate-800' : 'text-slate-400'}>
              {label}
            </span>
            {index < STEP_LABELS.length - 1 && <span className="ml-1 h-px flex-1 bg-slate-200" />}
          </div>
        ))}
      </div>

      {step === 1 && (
        <div className="space-y-3">
          <label className="label" htmlFor="wizard-station">Where should this file go?</label>
          <SearchableSelect
            value={selectedId}
            onChange={setSelectedId}
            groups={stationGroups}
            placeholder="Choose a station or auto-detect…"
            className="w-full"
          />
          <p className="text-xs text-slate-500">
            Each station shows its code — this is how the two Sto Niño sites are told apart.
            Auto-detect reads the station identity from the workbook's Metadata sheet.
          </p>
          {selected && (
            <div className="rounded-md border border-brand-100 bg-brand-50 p-3 text-sm">
              <MapPin size={15} className="mr-1 inline text-brand-600" />
              <strong>{selected.name}</strong> · {selected.station_code} ·{' '}
              {stationTypeLabel(selected.station_type)}
            </div>
          )}
        </div>
      )}

      {step === 2 && (
        <div className="space-y-3">
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
            <MapPin size={15} className="mr-1 inline text-slate-500" />
            Target station:{' '}
            <strong>{selected?.name || 'Auto-detect from file'}</strong>
            {selected && ` (${selected.station_code})`}
          </div>
          <label className="label" htmlFor="wizard-file">Source file (.xlsx, .xlsm or .csv)</label>
          <input
            id="wizard-file"
            type="file"
            accept=".xlsx,.xlsm,.csv"
            className="input"
            onChange={(event) => setFile(event.target.files?.[0] || null)}
          />
          {file && (
            <p className="flex items-center gap-2 text-xs text-slate-500">
              <FileSpreadsheet size={14} /> {file.name} — {(file.size / 1024 / 1024).toFixed(2)} MB
            </p>
          )}
          <p className="text-xs text-slate-500">
            The original file is preserved. Duplicate readings are skipped and nothing is overwritten.
          </p>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4">
          <div className="rounded-md border border-brand-100 bg-brand-50 p-4">
            <p className="text-xs uppercase tracking-wide text-brand-700">Importing into</p>
            <p className="mt-1 text-base font-semibold text-brand-900">
              {selected?.name || preview?.station?.name || 'Detected station'}
            </p>
            <p className="text-xs text-brand-800">
              {selected?.station_code || preview?.station?.station_code} ·{' '}
              {stationTypeLabel(selected?.station_type)}
            </p>
          </div>

          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <div className="rounded-md border border-slate-200 p-3">
              <p className="text-xs text-slate-500">Station found in file</p>
              <p className="mt-1 font-medium text-slate-800">
                {detected ? `${detected.code || '—'} — ${detected.name || 'unknown'}` : 'Not detected'}
              </p>
              {detected?.device_serial && (
                <p className="text-xs text-slate-500">Device serial {detected.device_serial}</p>
              )}
            </div>
            <div className="rounded-md border border-slate-200 p-3">
              <p className="text-xs text-slate-500">File summary</p>
              <p className="mt-1 font-medium text-slate-800">
                {preview?.total_rows ?? 0} rows ·{' '}
                {Object.keys(preview?.mapping?.measurement_columns || {}).length} parameters
              </p>
              <p className="text-xs text-slate-500">
                {preview?.warning_count ?? 0} warnings ·{' '}
                {preview?.mapping?.sheet_name || 'unknown sheet'}
              </p>
            </div>
          </div>

          {mismatch && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="flex items-center gap-2 font-medium">
                <AlertTriangle size={16} /> Station mismatch
              </p>
              <p className="mt-1 text-xs">
                The file says <strong>{detected.code}</strong> ({detected.name}), but you selected{' '}
                <strong>{selected?.station_code}</strong>. Check that you picked the right station.
              </p>
              <label className="mt-2 flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={override}
                  onChange={(event) => setOverride(event.target.checked)}
                />
                Import into {selected?.station_code} anyway
              </label>
            </div>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}
          {activeBatchId && <ImportProgressBar progress={progressQuery.data} />}
        </div>
      )}

      {error && step !== 3 && <p className="mt-3 text-sm text-red-600">{error}</p>}
    </Modal>
  )
}
