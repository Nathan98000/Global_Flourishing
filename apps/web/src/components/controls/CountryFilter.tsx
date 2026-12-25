// The Countries control: a PlaceFilter over the release's countries.

import type { Country } from '../../api/types'
import { PlaceFilter } from './PlaceFilter'
import { COUNTRY_WORDS } from './placeWords'

export function CountryFilter({
  countries,
  selected,
  onChange,
  variant,
}: {
  countries: Country[]
  selected: readonly number[]
  onChange: (codes: number[]) => void
  /** `panel`: the choices in place, under the label (the phone's sheet). */
  variant?: 'popover' | 'panel'
}) {
  return (
    <PlaceFilter
      words={COUNTRY_WORDS}
      places={countries}
      selected={selected}
      onChange={onChange}
      variant={variant}
    />
  )
}
