# Three minutes at NovaTech Industries

Start with the [quickstart](../README.md#quickstart). For automatic playback stop the two application servers, keep the disposable database running and install Chromium. Run `npx playwright test tests/portfolio.spec.ts --headed` from the repository root. Drop --headed for CI. The [test](../tests/portfolio.spec.ts) provisions temporary synthetic users, runs the actual gateway and downloads an incident PDF. Playback runs at test speed. Use the timings below for a narrated demo.

| Time | Action | What to explain |
| --- | --- | --- |
| 0–20 s | Open the [sample event](screenshots/incident-1440.png), then launch the [simulation lab](screenshots/lab-390.png). | Employee-024 signs in from LAPTOP-104 in Pune at 23:47 IST. The landing preview is static. Start the Pune scenario to generate a fresh event and trigger the after-hours rule. |
| 20–45 s | Switch to the named NovaTech fixture. Open [risk](screenshots/risk-1440.png) and expand an entity. | The test registers synthetic inventory, ingests this employee’s history and runs the detection window. The public lab remains isolated. Show the score contributions and distinguish higher risk from healthier posture. |
| 45–65 s | Group the pending alert in [Investigations](screenshots/cases-1440.png). | Open the case for the employee and device. An unusual hour warrants investigation. It does not prove misuse. |
| 65–90 s | Ask [SAGE](screenshots/sage-1440.png) to summarize this case. Open citation S1. | Check the cited sign-in against the event. The offline response uses scoped evidence and cannot execute actions. |
| 90–115 s | Open the [graph](screenshots/graph-1440.png). | Inspect the device and account among five nodes and four links. Keep the case identifier for the final check. |
| 115–155 s | Draft an internal review, save the preview and submit it in [Approvals](screenshots/workflows-1440.png). | A second analyst in a separate browser context reviews revision one and approves. The proposer cannot approve it. Execution remains separate. |
| 155–180 s | Create an incident snapshot in [Reports](screenshots/portfolio-1440.png) and download the PDF. | The test extracts the first page and checks the graph case identifier. The report is private and expires after 24 hours. |

Each run leaves synthetic rows in the disposable database. The public lab and named fixture replay the same scenario in separate organizations. The named fixture uses the small profile. No real account, outbound message or endpoint action is needed.
