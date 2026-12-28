# 10. Searches from the student's browser, and two free AI tries

Date: 2026-12-28

## The question

The website must cost nothing. OpenAlex gives every internet address some free searches each day, and
Gemini gives every key a free allowance. How do many students share a website without using these up?

## The decision

**Searches.** The student's own browser asks OpenAlex, so that each student uses their own free searches.

1. The page asks our program for something, as always.
2. If our program needs an answer from OpenAlex, it replies with the questions instead (`relay.py`).
3. The browser asks OpenAlex and sends our program the same request again, with the answers
   (`askOpenAlex.ts`). A trend report needs a few rounds.

Our program asks by itself if the student has an OpenAlex key, or if it looks up a single paper, which
is free.

**The AI.** Each account can use it twice before adding a key (`tries.py`). These tries use a key of the
website's owner. That key is only in the settings of the website.

- One profile or one question is one try. Comparisons need the student's own key.
- The whole website sends at most 40 requests a day with that key.
- A try that gives no answer does not count.
- Before the first one, the student confirms that they are 18 and reads what Google does with the text.
- There are none in the European Economic Area, Switzerland and the United Kingdom, because Google does
  not allow its free service there. If we cannot tell where somebody is, there are none either.

**Privacy.** `PrivacyPage.tsx` says what we keep and who else gets something. Whoever changes what
Episteme keeps or sends has to change that page too.

| Question | We chose | Why not the alternative |
|---|---|---|
| Who turns a question into addresses for OpenAlex | Still our Python code | Writing it again in the browser would give us two versions to keep the same |
| How the answers travel | Packed with gzip | The host accepts 4.5 MB, and a trend report needs about that much without packing |

## What we give up

- OpenAlex sees the internet address of the student. The privacy page says so.
- A student could send made-up answers. They would only spoil their own library.
- Somebody who deletes their account and signs in again gets two new tries. The daily limit still holds.
- An ad blocker or a school network can block OpenAlex. Then the page says so.
- We have not yet checked on the real website that OpenAlex counts each student separately.
