import { computed } from 'vue'
import { session } from '../store/session'
import { isGsnipersGeoTestIdentity } from '../utils/geoDemoIdentity'
import { useObservationPeriod } from './useObservationPeriod'

export function useGeoSnapshotPeriod() {
  const { queryParams, label } = useObservationPeriod()
  const testing = computed(() => isGsnipersGeoTestIdentity(session.user, session.tenantId))
  // Only the test adapter accepts an explicit Beijing date range for snapshots.
  const snapshotParams = computed(() => testing.value ? queryParams.value : undefined)
  return { testing, snapshotParams, periodLabel: label }
}
