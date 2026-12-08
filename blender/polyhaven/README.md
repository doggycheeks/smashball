# Poly Haven assets (CC0)

Source files for the photoreal parts of the maps, from https://polyhaven.com (CC0 1.0, public domain, no attribution
required; credited here anyway). Original downloads are not kept; these are the processed versions.

| File | Poly Haven asset | Used for |
|---|---|---|
| `trees.blend` | `island_tree_01`, `island_tree_02` (cut down by `../import_trees.py`) | Park trees |
| `leafy_grass_*_1k.jpg` | `leafy_grass` | Park lawn |
| `aerial_sand_*_1k.jpg` | `aerial_sand` | Beach sand |
| `../../assets/hdri/sky_*` | `kloofendal_48d_partly_cloudy_puresky` (park), `qwantani_sunset_puresky` (beach), `industrial_sunset_02_puresky` (rooftop), `kloppenheim_02_puresky` (stadium) | Skies (`../import_skies.py`) |
| `props.blend` | `painted_wooden_bench`, `plastic_monobloc_chair_01`, `metal_trash_can`, `plastic_crate_01`, `plastic_bottle_gallon`, `potted_plant_01`, `potted_plant_02` (cut down by `../import_props.py`) | Stadium courtside props |
| `park_props.blend` | `shrub_02` (variants b + d; the 1k glTF's diffuse JPG has no alpha: merge the separate `Alpha` map into an RGBA PNG and point the glTF at it before importing), `wooden_picnic_table`, `street_lamp_01` (cut down by `../import_props.py` with `PB_PROP_SET=park`) | Park shrubs, picnic tables, street lamps |
| `wood_chips_*_1k.jpg` | `wood_chips` | Park mulch beds |
