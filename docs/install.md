# Install Episteme

This guide is for adult students and researchers in any subject. You don't need to know how to code. You copy a few
commands, paste them into a window and press Enter.

Episteme is free. It runs on your own computer, and your papers and notes stay there. The first time
takes about 15 minutes, mostly waiting for downloads. You need about 1 GB of free space.

1. [Open a terminal](#1-open-a-terminal)
2. [Install the tools](#2-install-the-tools), once
3. [Download Episteme](#3-download-episteme), once
4. [Start Episteme](#4-start-episteme), every time you want to use it
5. [Get your free keys](#5-get-your-free-keys), when the page asks

Later: [update](#update-episteme) · [remove](#remove-episteme) · [fix a problem](#if-something-goes-wrong)

## 1. Open a terminal

A terminal is a window where you type commands instead of clicking.

- **Windows 10 or 11:** press the Windows key, type `PowerShell` and press Enter.
- **Mac:** press `Cmd` and the space bar, type `Terminal` and press Enter.
- **Linux:** press `Ctrl+Alt+T`, or look for Terminal in your apps.

To run a command from this guide, copy the whole grey box, paste it into the terminal and press
Enter. Paste with `Ctrl+V` on Windows, `Cmd+V` on a Mac and `Ctrl+Shift+V` on Linux. Wait until the
command has finished before you paste the next one.

Only paste commands from places you trust. That goes for this guide too: read them first if you like.

## 2. Install the tools

Episteme needs three free programs. **Python** runs the part that does the work, **uv** fetches what
that part needs, and **Node.js** runs the page you see.

### Windows

```powershell
winget install --id Python.Python.3.12 -e
winget install --id astral-sh.uv -e
winget install --id OpenJS.NodeJS.LTS -e
```

Type `Y` and press Enter if it asks you to agree to the terms. Click **Yes** if Windows asks whether
the program may make changes. If a program is already installed, that is fine.

### Mac

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

Then download Node.js from [nodejs.org](https://nodejs.org/en/download). Choose the macOS installer,
a file that ends in `.pkg`, and open it. You don't have to install Python, because uv does that.

### Linux

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.42.0/install.sh | bash
```

Close the terminal, open a new one, and run:

```bash
nvm install 24
```

The Node.js in your system's own app store is often too old, which is why this guide uses nvm. You
don't have to install Python, because uv does that.

### Check the tools, on every system

**Close the terminal and open a new one.** An open terminal doesn't notice new programs. Then run:

```
uv --version
node --version
```

You should see two version numbers. The one for Node.js must be `v24.15` or higher. If you see "not
found" or "not recognized" instead, go to [If something goes wrong](#if-something-goes-wrong).

## 3. Download Episteme

This puts Episteme in a folder called `episteme-main` inside your own user folder.

### Windows

```powershell
cd $HOME
curl.exe -fL -o episteme.tar.gz https://github.com/aykayrocks/episteme/archive/refs/heads/main.tar.gz
tar -xf episteme.tar.gz
```

### Mac and Linux

```bash
cd ~
curl -fL -o episteme.tar.gz https://github.com/aykayrocks/episteme/archive/refs/heads/main.tar.gz
tar -xf episteme.tar.gz
```

## 4. Start Episteme

Episteme is two programs that work together, so you need **two terminals open at the same time**.

### Windows

In the first terminal:

```powershell
cd $HOME\episteme-main\backend
uv run --no-dev python -m episteme
```

Open a second terminal, and leave the first one open:

```powershell
cd $HOME\episteme-main\frontend
npm.cmd ci
npm.cmd run dev
```

### Mac and Linux

In the first terminal:

```bash
cd ~/episteme-main/backend
uv run --no-dev python -m episteme
```

Open a second terminal, and leave the first one open:

```bash
cd ~/episteme-main/frontend
npm ci
npm run dev
```

### Open the page

The first start downloads some files, so give it a few minutes. When the first terminal says
`Uvicorn running on http://127.0.0.1:8000` and the second one shows `http://127.0.0.1:5173`, open this
address in your browser. Lines that start with `npm warn` or `npm notice` are normal.

**<http://127.0.0.1:5173>**

You should see a search box, and "Episteme is running." at the bottom of the page. Search for any
topic to try it.

That address means "this computer". Nobody else can open your Episteme.

**To stop Episteme,** press `Ctrl+C` in both terminals, or close them. On a Mac it is `Ctrl` too, not
`Cmd`. **To start it again,** repeat step 4. You can leave out the `ci` line then.

## 5. Get your free keys

A key is like a password that lets Episteme use another service in your name. You can search without
one. The page asks for a key when you need it, and shows a box to paste it into.

Keep your keys to yourself. Never put one in an email, a chat or a screenshot. Episteme saves them in
your computer's own password store.

### OpenAlex, to find papers

OpenAlex is a free index of research papers. Without a key you get about 100 searches a day, and with
a free one about 1,000. You don't need a payment card.

1. Create an account at [openalex.org/signup](https://openalex.org/signup).
2. Open [your key page](https://openalex.org/settings/api-key) and copy the key.
3. Paste it into the box in Episteme and press **Save**.

### Gemini, to understand and compare papers

Gemini is Google's AI. Episteme uses it to write the short answers about a paper. **Searching, saving
papers and taking notes all work without it.** Read this before you make a key:

- **You must be 18 or older.**
- **Don't use a free key in the EEA (the EU, Iceland, Liechtenstein and Norway), Switzerland or the
  UK.** As we read Google's terms, apps offered to people there must use its paid service.
- **Google can use what you send, and people may read it.** Send only papers that you have the right
  to share. Papers with a CC BY licence are the safest. Don't send private or unpublished papers. Don't
  send a PDF from a library subscription unless your library allows it.
- **Google says the service is for professional or business use, not consumer use.** It doesn't say
  which of the two studying is. Read [Google's terms](https://ai.google.dev/gemini-api/terms) and
  decide for yourself.
- **Make your own key.** Don't share one with other people.

This is our reading of the terms in December 2026. It is not legal advice, and terms can change.


1. Open [Google AI Studio](https://aistudio.google.com/apikey) and sign in with a Google account.
2. Accept Google's terms, if you agree with them. Google may make a first key for you. If the list is
   empty, press **Create API key**.
3. Copy the key, paste it into the box in Episteme and press **Save**.

You don't need a payment card. If Google offers to set up billing, you can skip it. In December 2026 a
free key allowed 20 requests a day for each AI model. A profile, a question or a comparison is one
request, or a few when Gemini is slow, because Episteme then asks the next model too.

### Groq, to help when Gemini is slow (optional)

Groq runs an open AI model very fast. Its free plan takes only short texts, so it can help with
abstracts, papers of up to about four pages and comparisons of a few papers. Longer papers always go to
Gemini, and you still need a Gemini key. Before you make a Groq key:

- **You must be 18 or older**, and Groq says its service is not for consumer use. Read
  [Groq's terms](https://console.groq.com/docs/legal/services-agreement) and decide for yourself.
- Groq says it doesn't train AI on what you send. It may keep it for up to 30 days to look into problems
  or abuse.

1. Open [your Groq key page](https://console.groq.com/keys) and sign in, or create a free account.
2. Create a key and copy it.
3. In Episteme, open **Settings**. Next to Groq, press **Add key**, paste the key and press **Save**.
   Episteme also offers this right after you add your Gemini key.

From then on, short texts go to Groq when Gemini is slow. To stop that, remove the key in Settings.

## Update Episteme

Your papers, notes and keys are kept outside the `episteme-main` folder, so an update doesn't touch
them. Stop Episteme first, then run the box for your system. It downloads the new version, removes the
old program and unpacks the new one.

If you changed files inside `episteme-main` yourself, copy them somewhere else first.

### Windows

```powershell
cd $HOME
curl.exe -fL -o episteme.tar.gz https://github.com/aykayrocks/episteme/archive/refs/heads/main.tar.gz
if ($LASTEXITCODE -eq 0) { Remove-Item -Recurse -Force episteme-main; tar -xf episteme.tar.gz }
```

### Mac and Linux

```bash
cd ~
curl -fL -o episteme.tar.gz https://github.com/aykayrocks/episteme/archive/refs/heads/main.tar.gz &&
  rm -rf episteme-main && tar -xf episteme.tar.gz
```

Then start Episteme as in [step 4](#4-start-episteme), with the `ci` line.

## Remove Episteme

Stop Episteme first. **The last part deletes your saved papers, PDFs and notes for good.** Leave it out
if you may come back.

### Windows

Delete your saved keys, then the program:

```powershell
cd $HOME\episteme-main\backend
uv run --no-dev python -m keyring del Episteme openalex
uv run --no-dev python -m keyring del Episteme gemini
uv run --no-dev python -m keyring del Episteme groq
cd $HOME
Remove-Item -Recurse -Force episteme-main, episteme.tar.gz
```

Delete your papers and notes:

```powershell
Remove-Item -Recurse -Force $env:LOCALAPPDATA\Episteme
```

### Mac and Linux

Delete your saved keys, then the program:

```bash
cd ~/episteme-main/backend
uv run --no-dev python -m keyring del Episteme openalex
uv run --no-dev python -m keyring del Episteme gemini
uv run --no-dev python -m keyring del Episteme groq
cd ~
rm -rf episteme-main episteme.tar.gz
```

Delete your papers and notes on a **Mac**:

```bash
rm -rf ~/Library/Application\ Support/Episteme
```

Delete your papers and notes on **Linux**:

```bash
rm -rf ~/.local/share/Episteme
```

A long error that ends in `PasswordDeleteError` or `NoKeyringError` only means that there was no such key
to delete.

You can also delete the keys themselves, on [OpenAlex](https://openalex.org/settings/api-key) and in
[Google AI Studio](https://aistudio.google.com/apikey). Python, uv and Node.js stay on your computer,
because other programs may use them. On Windows you can remove them under **Settings > Apps**.

## If something goes wrong

| What you see | What to do |
|---|---|
| `uv`, `node` or `npm` is "not recognized" or "not found" | Close every terminal and open a new one. If that doesn't help, do step 2 again. |
| `winget` is "not recognized" | Install **App Installer** from the Microsoft Store, then open a new terminal. |
| "running scripts is disabled on this system" | On Windows, type `npm.cmd` instead of `npm`, as in this guide. |
| "Episteme has stopped" on the page | The first terminal is closed or shows an error. Do its part of step 4 again. |
| "address already in use", or an error about port 8000 | Episteme is probably still running in another terminal. Close that terminal and start again. |
| The page opens at 5174 instead of 5173 | An older copy of the page is still running. Close its terminal and start again. |
| "This computer's password store did not accept the key" | On Linux, install and unlock a password store such as GNOME Keyring or KWallet. |
| Windows says that Smart App Control blocked something | Check that Python came from the command in step 2. Don't turn Smart App Control off. |
| A download stops halfway | Check your internet connection and run the same command again. Some university networks block downloads, so try another network. |

Still stuck? [Open an issue](https://github.com/aykayrocks/episteme/issues). Say which system you use
and paste the last lines from the terminal. Check first that no key is in them.
