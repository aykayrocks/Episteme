# 9. Keep only the text of a PDF on the website

Date: 2026-12-29

## The question

On a website, what happens to the PDFs that students add? Our free database has 1 GB, a PDF may have
50 MB, and our free host accepts only 4.5 MB at a time.

The first version, from the day before, put each PDF into the student's own Google Drive. That meant a
question after signing in, one more permission, and a program that had to talk to Drive. Students have the
file on their device anyway.

## The decision

- The website reads a PDF once, keeps the text of each page in the table `kept_texts`, and lets go of the
  file. The same goes for a free copy that Episteme downloads.
- The text belongs to one student. It goes when they remove the paper or delete their account.
- A PDF of up to 4 MB goes in one request. The page cuts a larger one into pieces of 4 MB. They wait in the
  table `upload_pieces` until the last one is there (`upload_pieces.py`).
- A quote opens the text of its page, because there is no PDF to open.
- `files.py` hides the difference. The rest of Episteme asks a "shelf" for the text of a file by its
  fingerprint. On someone's own computer the shelf is a folder with the PDFs, as before.

| Question | We chose | Why not the alternative |
|---|---|---|
| What to keep | The text | The PDFs of a few hundred students would fill any free storage, and we would answer for what is in them |
| Where a PDF is read | In our program, with `pypdf` | A second reader in the browser would give other text, and our repairs of symbols and quotes would not fit it |
| How large PDFs arrive | In pieces, through the database | The host takes larger requests only on a paid plan |

## What keeps the database small

- We read at most 200 pages, and keep at most a million letters of one PDF.
- Each student can have the pieces of one PDF at a time. Pieces that are older than an hour go when
  somebody next adds a large PDF.

## What we give up

- The website cannot show the PDF. For figures and tables, the student opens their own copy.
- Papers from the days with Google Drive keep their answers and quotes. For something new, Episteme
  downloads a free copy again, or asks the student to add their PDF again.

The table `drive_files` and the column `drive_permission` are still in the database, unused. The next
version should delete them. This one could not, because the old website reads them until the new one has
taken its place.
