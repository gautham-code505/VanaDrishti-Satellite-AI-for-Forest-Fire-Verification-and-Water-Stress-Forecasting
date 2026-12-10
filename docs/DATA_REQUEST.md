# VanaDrishti — data request (for the NIELIT supervisor to send to the forest departments)

VanaDrishti already runs on public satellite data (fire, water, dry-season stress, clearing alerts). Two planned
modules cannot be built well from public data alone. We tried Senna from public sightings in December 2026: only
4 usable public records fall inside the five reserves, and satellite greenness alone does not separate Senna
from the surrounding forest (AUC 0.54, where 0.5 is chance). Any one of the items below unblocks a module.

All data stays inside the project, is used only for research and the department's own decision support, and is
never published at finer than 1 km. Exact water-source and sensitive-species locations are never shown.

## 1. Senna spectabilis (Tamil Nadu: Mudumalai, Sathyamangalam, Anamalai; Karnataka: Bandipur, Nagarhole)
- Mapped Senna stands: polygons or GPS points with date, density class (scattered / moderate / dense) if known.
- Removal works: plot outline or GPS, removal method, dates (start, end), and any later re-survey of regrowth.
- Format: shapefile, KML, GeoJSON or a spreadsheet with latitude/longitude. Any year since 2018.
- Use: a Senna map (where it is) and a regrowth check (whether removed plots are coming back), validated against
  these records with spatial cross-validation.

## 2. Human–wildlife conflict (any of the five reserves; Karnataka e-Parihara records are ideal)
- Incident records: date, village or GPS point, species, damage type (crop, property, livestock, human injury).
- Personal details (names, phone numbers, compensation amounts) are **not** needed and should be removed.
- Use: a monthly conflict-risk map per 1 km cell for the fringe villages, checked against later incidents.

## 3. Beat boundaries
- Beat polygons (or a map from which we can draw them) for the five reserves, so alerts go to the right beat.

## Contact
Gautham (NIELIT internship), via the NIELIT supervisor.
