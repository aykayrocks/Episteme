# 9. Keep PDFs in each student's own Google Drive

Date: 2026-12-28

## The question

On a website, where do the students' PDFs go? Our free database is far too small for them, and our
free host accepts and sends only a few megabytes at a time. A PDF may have 50 MB.

## The decision

- On the website, a PDF is in the student's own Google Drive. We store only its fingerprint and Google's
  number for it, in the table `drive_files`.
- A PDF that the student picks from Drive stays where it is. One from their device, or a free copy that
  Episteme finds, goes into a folder called "Episteme" in their Drive.
- The browser sends and opens PDFs itself, straight to and from Google. For that it gets a pass from us
  that works for an hour, and only for the files that the student picked or that Episteme made.
- Our program reads a PDF from Drive when it needs the text. It keeps no copy.
- `files.py` hides the difference. The rest of Episteme asks a "shelf" for a file by its fingerprint. On
  someone's own computer the shelf is the same folder as before.

| Question | We chose | Why not the alternative |
|---|---|---|
| Where PDFs are | The student's Drive | Storage of our own costs money once many students use it, and we would answer for what is in it |
| Who sends the file | The browser | The host refuses large files that go through our program |
| How a free copy is not stored twice | A mark with the fingerprint, which Drive keeps with the file | A name can change, and two papers can have the same one |

## When something goes wrong

| What happened | What Episteme does |
|---|---|
| The student said no to Drive | Everything works except adding PDFs. The button for that explains why, and offers to connect Drive. Free copies are still read, but not kept |
| They took the permission back at Google | The same, from the first time that Google refuses |
| They deleted a PDF in Drive | The answers and quotes stay. Episteme says that the PDF is gone and how to add it again. It downloads a free copy again by itself |
| Drive is full | Episteme says so. Free copies are still read |
| The PDF is refused, because it looks like another paper | The copy that the browser has just put there goes to the bin of Drive |

## What we give up

- Removing a paper from Episteme does not delete its PDF from Drive. The file is the student's.
- A free copy that is not in Drive is downloaded again each time that Episteme needs its text.
- While the Google project is in test mode, a student has to connect Drive again every 7 days.
- Most phones cannot show a PDF inside a page. There the student opens it in Google Drive.
