# 6. Make the files to download in the browser

Date: 2026-12-27

## The question

Students want to keep what they made in Episteme: profiles, comparisons, notes, reports about a
field and saved gaps. Which types of file should they get, and which part of Episteme should make them?

## The decision

- **Word** for everything, because students change the text or copy from it. **PDF** for everything, to
  read, print or send. **Excel** for the table of a comparison, because a table with many papers does not
  fit on paper.
- The page makes the files, not the backend. The sentences of a comparison are written in the page
  (`sayInWords.ts`), so a backend that made files would need the same rules a second time.
- Word and PDF are written from one description of the content (`download/content.ts`), so they always
  say the same.
- The chart in a report is a picture that the browser draws, because Word and a PDF can both show one.
  The tables behind the other charts are real tables, so students can copy the numbers.

| Part | We use | Why not the alternative |
|---|---|---|
| Word | docx | Word can open a web page saved as .doc, but it warns the user first |
| PDF | pdfmake | Printing the page needs no library, but the user has to find "Save as PDF", and links and page breaks are harder to control |
| Excel | write-excel-file | exceljs is about ten times larger and has had no new version since 2024. A CSV file has no second sheet for the quotes |
| Letters in a PDF | Roboto, and DejaVu Sans for signs that Roboto lacks | A font with every letter in the world is far too large |

All of them are free. They run inside the browser, where Windows Smart App Control has nothing to block.
npm also installs a few ready-made programs (`bare-fs` and others) that write-excel-file needs only
outside a browser. Episteme never starts them.

## What we give up

- These libraries and fonts are large, about 3 MB. The browser gets them only when somebody downloads a
  file.
- A PDF has only the letters of its two fonts. For Chinese, Japanese, Arabic, Hebrew and some others,
  Episteme says so and suggests Word, which uses the letters on the user's computer.
