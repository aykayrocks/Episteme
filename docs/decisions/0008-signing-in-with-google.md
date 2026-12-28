# 8. Sign in with Google, and keep keys in the browser

Date: 2026-12-28

## The question

On a website, how do we know whose library to open, and where do each student's own keys go?

## The decision

- Students sign in with Google. Episteme never sees a password. Google also asks whether Episteme may
  use Google Drive, but only for files that the student picks or that Episteme makes. A student can say
  no and is still signed in.
- Searching and ticking papers need no account. A visitor gets a library that lasts a day. When they
  sign in for the first time, it becomes theirs. If they have an account, the ticked papers move there.
- Everything else that a visitor could change is refused in one place, `visits.py`. A new route is
  refused too, until someone adds it to the list there.
- The website does not store anybody's key. It locks the key and gives it to the student's own browser
  as a cookie that no script can read. The key opens only while that student is signed in.
- "Delete my account" deletes the row in `users`, and with it all that the student owns and the
  permission from Google. Files in their Google Drive stay.
- A copy on someone's own computer has none of this, and works as before.

| Question | We chose | Why not the alternative |
|---|---|---|
| Who checks the student | Google, asked by our own code | A sign-in service of another company did not say whether it can also ask for Drive |
| Where keys stay | Locked in the browser | In the database, one leak would give away everybody's keys |
| Locking | Fernet, from the package `cryptography` | Writing our own is how mistakes happen |

## What we give up

- A student adds their keys again on every new device.
- Signing out forgets only this browser. A copy of its cookie would work for up to 30 days, unless the
  account is deleted.

## What the website needs

| Setting | What it is |
|---|---|
| `EPISTEME_ADDRESS` | Its address, such as `https://episteme.example`. This turns the website on |
| `EPISTEME_GOOGLE_ID` and `EPISTEME_GOOGLE_SECRET` | From the Google Cloud project. Google must know the address `/api/sign-in/done` |
| `EPISTEME_GOOGLE_KEY` | An API key that works only for Google Picker and only from our address. The browser sees it (see 0009) |
| `EPISTEME_CONTACT` | An email address or web page where people can reach us. The privacy page shows it |
| `EPISTEME_FREE_KEY` | A Gemini key for the free tries (see 0010), from a Google project without billing. Without this setting there are none |
| `EPISTEME_LOCK` | A secret from `Fernet.generate_key()`. With a new one, everybody signs in again and adds their keys again |
| `EPISTEME_DATABASE_URL` | The PostgreSQL database |

## How it goes online

`vercel.json` puts the page and the program on Vercel, in Singapore, next to the database. `website.py`
starts the program. While Vercel builds a new version, `python -m episteme.online` updates the database.

A push to GitHub does not change the website. Somebody has to start each new version on purpose.
