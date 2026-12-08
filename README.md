# Meeting Brain

Live meeting companion for Windows and macOS. Runs on your computer and uses **your existing Claude subscription** through the Claude Code CLI (no API key).

## What it does
- **Live captions**, local and private: Whisper runs on your machine. Their side = system audio, your side = microphone. Each line shows its language (e.g. "Mixed: Tamil + English").
- **Translation** of every line into the language you pick, including mixed-language sentences.
- **New words**: jargon, slang, acronyms and foreign words are underlined with an instant meaning. Click any word for a definition. The Words tab keeps a list.
- **Instant answers**: questions heard in the call (or typed in the Ask box) get a short spoken-style answer. Current facts (weather, news, prices) use Claude's web search.
- **Memory** (toggle): resume, PDFs/DOCX, website links, pasted LinkedIn text, "About me", and your past meeting notes are searched locally and given to Claude for each answer.
- **Notes** at the end: summary, decisions, action items, open questions, new words. History keeps every meeting; export to Markdown.
- **Long-term memory that stays small**: transcripts older than 30 days shrink to notes, notes older than 6 months to monthly digests, months older than 2 years to a yearly digest. Runs weekly in the background; Memory tab shows size and a "Shrink now" button.
- **Practice**: rehearse interviews or hard conversations against your own background with feedback. Rehearsal only.

## By design
The window is always visible (screen share and recordings included) and says "Transcribing". Each session starts with a consent check. If a call looks like a job interview, live answers switch off; notes, translation and Practice still work.

## Run it
1. Install Node 22+, then the Claude CLI: `npm i -g @anthropic-ai/claude-code`, run `claude` once and sign in with your Claude account.
2. `npm install` then `npm start`.
3. First launch downloads the Whisper model (~150 MB, once). Settings can use `tiny` (faster) or `small` (more accurate) in `settings.json`.
4. macOS: allow Microphone and Screen Recording (needed for the other side's audio, macOS 13+). Windows: nothing extra.

## Build installers
`npm run dist:mac` on a Mac, `npm run dist:win` on Windows, or run the **Build desktop apps** GitHub Action. Installers are unsigned: macOS needs right-click → Open; Windows shows SmartScreen.

## Tests
`npm test` (unit). `node test/live.js` (real Claude, needs sign-in). `xvfb-run -a npx electron --no-sandbox test/ui-smoke.js` (UI smoke).

Data lives in the app's user-data folder: settings, knowledge, sessions, models. Audio is never saved or sent anywhere; only transcript text goes to Claude.

## v2.0
Sentence assembly (pauses no longer split sentences), context-aware correction of mis-heard words, who-is-speaking labels (click a name to rename), a profile "brain card" built from your documents, replies in your voice as professional Indian English with clickable richer words, quick "teach a fact" and refine buttons, overlay mode, native macOS look (light and dark).

## v2.1
- Replies are short spoken beats (about 35-110 words), not paragraphs. Set length and text size in Settings.
- Prepare tab: describe the meeting, attach files (PDF, Word, Excel, text), add updates; get talking points, numbers, likely questions, risks and asks. Replies in the meeting use this brief.
- Script tab: paste or open a script, press Start, read aloud; the app highlights and scrolls as you speak.
- Transcribe-only setting and Copy transcript button.

## v2.2: connection, data, updates, accounts

- **Connect Claude** (Settings, Account and data): paste an Anthropic API key. It is encrypted with the OS keychain and used for all replies. Without a key the app uses the Claude CLI as before. Anthropic does not allow third-party apps to sign users in with a Claude.ai subscription, so the key route is the supported in-app option.
- **Your data**: shows the local folder and opens it.
- **Updates**: electron-updater against a feed URL (`updateUrl` in config). Needs signed builds to apply on Mac and Windows.
- **Accounts and usage counts**: email one-time-code sign-in and anonymous event counts run against Supabase once `supabaseUrl` and `supabaseAnonKey` are set (config.json in the data folder, or MB_SUPABASE_URL and MB_SUPABASE_ANON_KEY). Until then they are off and the app works fully without them. Events never include transcript text, audio or file contents, and can be turned off in Settings.
- `backend/supabase/migrations/001_init.sql` creates the tables (profiles, events, announcements, releases, funnel view) with row-level security.

Run `npm install` after unzipping (adds electron-updater).

### Any language, translated at once
Whisper detects the spoken language itself (about 99 languages). With "Instant English translation" on and Translate into set to English, non-English phrases are also run through Whisper's built-in translate mode on your computer, so an English line appears under the original as soon as the phrase is heard. Claude then refines it with context a moment later. Whisper translates into English only; other target languages come from Claude, which is a little slower. The extra pass adds some processing time per non-English phrase, so turn it off in Settings if your computer struggles. Accuracy on rare languages and heavy accents is lower and not yet measured here.
