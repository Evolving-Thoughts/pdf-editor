---
id: schwaerzen
title: Redact safely
keywords: redact, redaction, black out, IBAN, confidential, secret, remove, bar, unreadable, sensitive data, names, initial
---
With “{tool:redact}” from “More”, drag areas over whatever no one should see, or select text and choose “Redact” (next to it, “Highlight” sets a highlighter instead); “Search words and redact …” under “Find text” in the tool opens the search, which redacts all hits if you want. Until you apply, everything is only pending. When applying, the app removes everything under the areas from the file: text, including invisible text such as white text or text recognition, as well as images, shapes, form fields and annotations. Fonts lose characters that no longer occur anywhere afterwards. Text next to the areas stays selectable and searchable.

- If the app does not understand a page with full certainty, only that page becomes an image; the dialog says so beforehand. A cross-check reads the result once more. If it finds leftovers, the page becomes an image; if that does not help either, nothing is applied.
- “Find sensitive data …” looks, without AI, for IBANs, card, tax ID, social security, ID card and passport numbers (only with a matching check digit), email addresses, phone numbers, BICs, postcodes with town, streets, dates and values next to “Name:” or “Customer number:”. Names only if you enter them, then every occurrence. Untick in the list what should stay; the search can miss things. “Recognize text” under “More” makes scanned pages searchable.
- The position and size of the bars stay visible. Only what lies under an area is removed: the same detail elsewhere stays. “Redact words: keep first letter” keeps the first letter of search hits, names and selected text (“M”, for double-barrelled names “M-L”); the bar still shows how long the name is.
- The original file, recent PDFs and history on this device still contain everything. Only pass on the exported PDF.
