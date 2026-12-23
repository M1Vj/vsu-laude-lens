# VSU Laude Lens

[Open VSU Laude Lens](https://vsu-lens.m1vj.com/) to calculate your general weighted average (GWA) and see what grades you need for Latin honors at Visayas State University. Enter subjects manually or import your semesters from the CumulusOne MyVSU Student Portal. The planner shows pending grades separately and lets you adjust PE and NSTP inclusion for your batch.

This is an independent student project. Only the VSU University Registrar can confirm eligibility for honors.

## Run locally

Use Node.js 24. The app has no runtime dependencies.

```bash
npm test
npm run check
npm run dev
```

Open `http://127.0.0.1:3000`. To explore the populated dashboard without a login, visit `http://127.0.0.1:3000/sample`. The development server supplies six fictional semesters for that page. It skips saved records and does not save your changes.

For an optional browser check, run `node scripts/smoke-ui.cjs` with the local server running and Playwright available to Node. It uses a fresh Chromium context and synthetic grades, and blocks the grades endpoint. Set `PORT` and `CHROMIUM_PATH` if needed.

To use the manual calculator offline, run `npm run build:portable` and open `VSU-Laude-Lens.html` in the project folder. Set `PORTABLE_OUTPUT` to write the file elsewhere. The offline copy cannot import grades from the portal.

## Privacy

The server forwards credentials to the official VSU authentication service for the duration of one request. It has no database and does not store passwords, VSU tokens, or grade records. Browser snapshots are opt-in and contain normalized grades only. Deploy over HTTPS before allowing other students to use it.

## Grade interpretation

The default sourced bands are Summa `1.000–1.200`, Magna `1.201–1.450`, and Cum Laude `1.451–1.750`. This tool is advisory; the VSU University Registrar determines official eligibility and applies the rules for each batch.

