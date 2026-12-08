Public structure metadata retrieved from Sefaria on 2026-09-29. These fixtures
contain schemas, shapes and alternative chapter references, not book texts.

- Index: `https://www.sefaria.org/api/v2/raw/index/{title}`
- Shape: `https://www.sefaria.org/api/shape/{title}`
- Docs: https://developers.sefaria.org/reference/get-shape

Titles: Genesis, Chullin, Mishnah Berakhot, Sha'arei Orah. Integration tests use
these snapshots through a local HTTP server and never depend on the live API.
