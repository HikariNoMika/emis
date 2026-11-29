import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import UploadWizard from '../components/uploads/UploadWizard'
import ErrorState from '../components/ui/ErrorState'
import LoadingSpinner from '../components/ui/LoadingSpinner'
import PageHeader from '../components/ui/PageHeader'
import { useStations } from '../hooks/useStations'
import { extractError } from '../services/api'
import { findStationByName } from '../utils/stations'

/**
 * Entry point from the AWS sidebar when a site has not been imported yet.
 * The guided wizard either reuses an existing station or creates one from the
 * site name, then reviews the file before importing.
 */
export default function AwsUploadPage() {
  const [params] = useSearchParams()
  const siteName = params.get('name') || 'New AWS station'
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const stationsQuery = useStations({ page: 1, per_page: 100 })
  const existing = findStationByName(stationsQuery.data?.data || [], siteName)
  const [notice, setNotice] = useState('')
  const [wizardOpen, setWizardOpen] = useState(true)

  if (stationsQuery.isLoading) return <LoadingSpinner label="Loading stations…" />
  if (stationsQuery.isError) {
    return (
      <ErrorState message="Could not load stations." onRetry={stationsQuery.refetch} />
    )
  }

  return (
    <div>
      <PageHeader
        title={`Upload data — ${siteName}`}
        description="Pick the station, choose the file, then review the detected station before importing."
      />

      {existing && (
        <p className="mb-4 text-sm text-slate-600">
          This station already exists as{' '}
          <button
            type="button"
            className="font-medium text-brand-600 underline"
            onClick={() => navigate(`/aws/${existing.id}`)}
          >
            {existing.name} ({existing.station_code})
          </button>
          . You can still upload another file with the wizard below.
        </p>
      )}

      {notice && <p className="mb-4 text-sm text-brand-700">{notice}</p>}

      <div className="card max-w-3xl p-5">
        <p className="text-sm text-slate-600">
          The upload wizard opens automatically. Follow the three steps to assign and review the file.
        </p>
        {!wizardOpen && (
          <button type="button" className="btn-primary mt-3" onClick={() => setWizardOpen(true)}>
            Open upload wizard
          </button>
        )}
        {wizardOpen && (
          <UploadWizard
            initialStationId={existing?.id}
            siteName={existing ? null : siteName}
            onClose={() => setWizardOpen(false)}
            onComplete={(result, station) => {
              setWizardOpen(false)
              queryClient.invalidateQueries({ queryKey: ['stations'] })
              setNotice(
                `Imported ${result?.summary?.imported_rows ?? 0} readings into ${station?.name || 'the station'}.`,
              )
            }}
          />
        )}
      </div>
    </div>
  )
}
