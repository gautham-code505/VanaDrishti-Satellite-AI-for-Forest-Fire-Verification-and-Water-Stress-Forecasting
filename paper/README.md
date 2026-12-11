# VanaDrishti — IEEE conference paper draft

- `vanadrishti_ieee.tex` (IEEEtran, conference), `refs.bib`, `figures/` (copied from `ml/outputs/paper/`).
- Build: upload this folder to Overleaf (compiler pdfLaTeX), or `latexmk -pdf vanadrishti_ieee.tex`.
- Red `[...]` marks (`\tbd{}`) are for the authors: names and affiliations, study-area citations, the DIST-ALERT
  product citation, sources for the two stress events, the hand-check table (from `python -m clearing.evaluate`),
  acknowledgements. Remove `\tbd` before submission.
- Every number is from `ml/outputs/paper/results.json`, `ml/outputs/*_metrics.json` or
  `ml/outputs/paper/senna_feasibility.json`. If a model is re-run, update the text from those files.
- Check the target venue's page limit and template version before submitting.
