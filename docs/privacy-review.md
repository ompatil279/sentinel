# Access and privacy review

## Boundaries

The browser sends a host-only secure session cookie to the same-origin gateway proxy. Authenticated writes also require an origin and CSRF challenge. Private API responses, including errors and download responses, carry no-store, no-referrer and nosniff headers. WebSockets validate the origin and check session and organization at every poll. Public health probes do not expose organization records.

The identity connection loads current membership and locks it during authorization. Telemetry queries switch to a PostgreSQL role subject to row policies. Identity, audit, job scheduling and disposal code also performs privileged queries. A compromised privileged connection could cross organizations. Use separate runtime and migration credentials with minimal grants before hosting.

## Session assurance

Set SENTINEL_SSO_ONLY=1 and configure the documented provider values to disable password login and invitation signup. Only provider sessions established after the assurance migration and temporary isolated labs remain eligible. An organization switch carries forward the verified session flag. Rotate sessions when changing provider or assurance policy. Local password mode does not provide MFA. Provider tests simulate issuer, subject and assurance. A real provider, identity lifecycle, upstream throttling and step-up authentication still require deployment review.

## Data lifecycle

- Event imports allowlist payload fields. Cloud import uses account-scoped pseudonyms. Source IDs and audit metadata remain linkable. Restrict file selection to approved data.
- SAGE selects bounded records after tenant authorization. Lab summaries stay offline. The optional local classifier receives question text. Keep it disabled around sensitive questions. Suggestions have no execution authority.
- The projection worker scopes each drain to one organization. Report workers check membership before capturing and downloads check it again. Private snapshots expire after 24 hours. Run the report worker for physical cleanup. Expired lab deletion runs on subsequent successful launches.
- Evidence hold blocks deletion. Unheld evidence can be deleted under database policy, subject to existing references. Retention targets do not schedule event or evidence deletion. No automatic hold release is implemented.
- Keep database dumps, environment files and real telemetry outside Git. Encrypt backups before transfer, isolate decryption keys from storage, restrict restore operators, and test restoration to a clean database. Revoke restored sessions and invitations before any reconnection. Reapply deletions, holds and retention state since the backup. The local PostgreSQL cluster does not demonstrate production encryption or key rotation.

## Verification and open work

The gateway suite exercises the five roles against two controlled tenants, invalid writes, revoked permissions, expired downloads, reused database connections, redaction, held and unheld evidence, lab cleanup and duplicate job handling. The default role model still permits viewers to read scoped event summaries and search. Review that entitlement before onboarding sensitive sources. Operator audit events are stored locally without external immutable archiving. Enforce request size and rate limits at ingress. No live provider or external destination was contacted for this review.
