# 7. Give each person a library of their own

Date: 2026-12-28

## The question

Episteme had one library for the whole program. On a website, many students use the same program. How
do we keep their papers, notes, lists, comparisons, reports and gaps apart?

## The decision

- There is a table `users`, and every other row has an owner. A copy of Episteme on someone's own
  computer has one user, number 1, who owns everything that was there before.
- The check is in one place, `people.py`. Its session adds the owner to every query by itself. A test
  fails if another file opens a session without it.
- Two students who keep the same paper each have a row for it. The facts about the paper are then stored
  twice, but the notes, the profile and the PDF of one student can never end up with another.
- Each user has a folder of their own for PDFs.
- The website uses PostgreSQL, and a laptop keeps its SQLite file. GitHub runs the tests on both.

| Question | We chose | Why not the alternative |
|---|---|---|
| Facts about papers | A copy for each student | Storing them once saves some space, but then every paper needs two rows that belong together, and most of the code changes |
| Where to check the owner | In the session | In each query, one forgotten check would show a student's papers to another |
| Two changes at once | One after the other, for each student | Side by side, two searches could add the same paper twice |

## What we give up

- A paper takes a few kilobytes for each student who keeps it.

## What is still missing for a website

`create_app` has an argument `who`, which says whose request it is. Until there is a Google sign-in, that
is always user 1. The keys, and the switch for Groq, still belong to the computer.
