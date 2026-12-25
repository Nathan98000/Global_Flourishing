# Placeholder: `make service` (scripts/service.py) puts flourish.duckdb,
# manifest.json and country_correlations.parquet here in the folder it
# uploads, and the Cloud Run workflow the first two from the private bucket,
# before the image is built; CI builds with the directory empty and the
# image reports data=absent (ADR-0007, ADR-0036).
