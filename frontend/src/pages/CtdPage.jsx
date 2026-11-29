import EmptyState from '../components/ui/EmptyState'
import ErrorState from '../components/ui/ErrorState'
import LoadingSpinner from '../components/ui/LoadingSpinner'
import { useStations } from '../hooks/useStations'
import { extractError } from '../services/api'
import AwsStationPage from './AwsStationPage'

// CTD = Conductivity, Temperature, Depth. This view is pinned to the single
// ZENTRA logger whose station code starts with "z6-" — never the other
// Sto Niño station (06-02485), which is a weather station.
const CTD_CODE_PREFIX = 'z6-'
const CTD_TYPE_CODES = [
  'water_level',        // depth
  'water_temperature',  // temperature
  'ec',                 // conductivity
  'system_battery_voltage',
  'system_temperature',
]

export default function CtdPage() {
  const stationsQuery = useStations({ page: 1, per_page: 100 })

  if (stationsQuery.isLoading) return <LoadingSpinner label="Loading CTD station…" />
  if (stationsQuery.isError) {
    return (
      <ErrorState
        message={extractError(stationsQuery.error)}
        onRetry={stationsQuery.refetch}
      />
    )
  }

  const station = (stationsQuery.data?.data || []).find((item) =>
    item.station_code?.toLowerCase().startsWith(CTD_CODE_PREFIX),
  )

  if (!station) {
    return (
      <EmptyState
        title="CTD station not found"
        description={`No station with a code beginning "${CTD_CODE_PREFIX}" exists yet. Create or import the ZENTRA CTD station first.`}
      />
    )
  }

  return (
    <AwsStationPage
      key={station.id}
      fixedStationId={station.id}
      allowedTypeCodes={CTD_TYPE_CODES}
      brand="CTD"
      description={`${station.name} (${station.station_code}) — CTD readings, statistics and trends.`}
    />
  )
}
