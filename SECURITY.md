# Security model

VSU Laude Lens is a stateless grade viewer and calculator. It does not create its own user accounts, issue cookies, or persist VSU credentials. The `/api/grades` function forwards a username and password to the fixed official VSU API host, keeps the returned token only in function memory, and returns an allowlisted academic-record shape without the token or profile data.

## Controls

- Login requests are accepted only from the two exact production origins and the two loopback development origins. Opaque `file://` origins and arbitrary Vercel preview domains are rejected before any VSU request.
- The login endpoint accepts only `POST` JSON, caps bodies at 4 KiB, allowlists the two credential fields, validates their types and lengths, returns generic errors, and disables caching.
- Upstream traffic uses fixed HTTPS origins, a 15-second timeout, and rejects redirects. User input never controls an outbound URL.
- Repeated attempts are throttled per hashed username-and-IP pair and per IP. Production also uses a Vercel Firewall rate-limit rule for `/api/grades` when the hosting plan supports it.
- Production headers enforce a strict Content Security Policy, HTTPS persistence, clickjacking protection, MIME sniffing protection, same-origin isolation, a no-referrer policy, and restrictive browser permissions.
- Passwords and VSU tokens are never written to browser storage, logs, exports, or API responses. The password field is cleared before the network wait begins.
- Saving normalized grades locally is opt-in. Saved snapshots are treated as untrusted and schema-normalized before rendering. Dynamic VSU text is HTML-escaped, and CSV exports neutralize spreadsheet formulas.
- The app has no runtime third-party packages. The lockfile is retained and `npm audit --omit=dev` is part of release verification.

## Important boundary

The downloaded single-file build supports the manual calculator but intentionally cannot submit VSU credentials. A local file has an opaque origin that any other local HTML file can share, so allowing it to call the public credential proxy would weaken origin isolation. The hosted versions of Laude Lens at `https://vsu-lens.m1vj.com` and `https://vsu-laude-lens.vercel.app` can import grades from the CumulusOne MyVSU Student Portal. Each address has its own browser storage. Grades saved at one address stay there.

No web application can protect a password on a compromised device, browser, extension, or upstream VSU service. Students should use the hosted HTTPS URL, avoid shared devices, and close the page after use.
