# Grimmory Spinnoff

The canonical repository is https://github.com/digitalwm/grimmory-spinnoff and its
working branch is `main`. The original project remains
https://github.com/grimmory-tools/grimmory. This version is experimental and is
built from source; upstream release images do not contain these improvements.
The upstream license, notices, original authorship, and full commit history are retained.

## Included local work

- BookDrop selection across pages, progress reporting, and per-file import transactions.
- Coordination of library monitoring while importing, source-file preservation on
  failed imports, and rejection of overlapping BookDrop imports and deletions.
- Lightweight sidebar entity counts with bounded refreshes and scope-aware caching.
- Metadata identity validation before automatic provider results are merged;
  unrelated title/author matches are rejected, and old conflicting bulk-import
  proposals fall back to embedded metadata.
- Administrator catalogue reconciliation for duplicate records sharing one registered file,
  with explicit previews, preserved reading data, and durable receipts.
- The custom `grimmory-importer/` application, including consolidation and repair tools.
- `deploy/spinnoff/` Compose configuration, environment template, and MariaDB tuning.

The metadata completeness score remains a measure of populated fields, not identity
confidence. Ambiguous matches may need manual metadata selection. Existing library
records have not been subjected to bulk duplicate or metadata cleanup.

## Legacy collection identification

Legacy preparation reads remaining Calibre metadata.opf sidecars when embedded
metadata cannot be read. It sends the filename, full source path, relative path, and folder
hints to the LLM, alongside embedded metadata and a bounded opening-text sample.
AZW/AZW3/MOBI/FB2 files can supply text through a temporary Calibre conversion.
If a scanned file disappeared or its metadata is unreadable, the model can still
suggest title/author from path evidence for manual review. Missing files are marked
unavailable and cannot be staged; path-only suggestions stay below 50% confidence.
Changed source bytes invalidate preparation. Rescanning removes stale inventory rows.

## BookDrop metadata matches

Stored fetched suggestions are revalidated against embedded title/author identity
when read, including proposals created before the identity guard existed. Rejected
suggestions remain in the database for inspection but are omitted from copyable API
metadata. Each import reloads its BookDrop record inside its per-file transaction,
so lazy metadata validation runs with an active persistence context. The review list shows a rejection warning and uses the original file metadata.
Bulk edits start from the original metadata when a cached suggestion is invalid.
Import requests from stale clients cannot submit a mismatched copied identity while
that rejected suggestion remains stored. Existing automatic imports retain their
embedded-metadata fallback.

## Session resilience during duplicate handling

Duplicate scans load detached card/identity snapshots in four bounded database
queries plus one read of remembered duplicate exclusions, then release the connection before grouping and mapping results. They do
not hydrate full-library ORM relations. Direct merges query file records only for
the selected books. Title/author connectivity uses an author index rather than
comparing every pair in a title group.

If authentication cannot read the database, the JWT filter returns retryable 503
instead of misreporting a valid session as unauthorized. Frontend refresh failures
caused by connectivity, throttling or server errors retain the current tokens and
route; rejected credentials still clear the session. Server-side authorization
remains required for every protected request.

## Human duplicate decisions

In the detailed review screen, when identity validation disagrees with the
administrator, **I confirm these are
the same book — use my target** requests a new preview bound to that decision.
The final merge still requires its confirmation and current token; the override
only resolves title/author identity checks, not file integrity, reading conflicts,
permissions or device-state checks. The receipt archives the human decision.
Changing the keeper resets identity confirmation.

**Not duplicates — keep separate** stores pair exclusions in the database.
**Separate this book from group** excludes that record from each other member
while keeping the remaining candidates available. Both duplicate scanners honor
these decisions, including indirect connected groups. No files or metadata are
changed by separation. Exclusion rows are removed if either book is deleted.

## Catalogue duplicates

Open a library's menu, then **Manage library → Find duplicates → Catalogue duplicates**.
Administrators can search titles/filenames, scan duplicate candidates, inspect a
complete group, choose the surviving record, and merge straightforward groups directly from the list. **Merge** runs the
checks and commits a straightforward group in one operation and stays on the list.
In **Formats and potential duplicates**, a blocked author or title identity check
shows **Same book / author — merge into selected target** on that group. Clicking
it records the human identity decision and merges directly into the selected target,
without a review screen or another confirmation. Other safety checks still run;
remaining blockers stay inline. Automatic batch merging never confirms identity.

Blocking issues appear inline; **Resolve issue** opens the assessment only when
explicitly selected. Merge never opens a preview automatically. **Inspect group** remains available
for manual review at any time. Scanning and previewing are read-only.

**Merge straightforward groups** checks the entire scanned list after one batch
confirmation. It processes one group at a time, leaves complex groups for review,
and can stop after the current operation. Keep the window open during the batch.
Transport/authorization/server/throttling failures pause the batch with a visible
reason. **Resume remaining groups** continues only groups not yet attempted, using
the original batch confirmation; uncertain failed operations are never retried
automatically. Stop after current group also preserves the remaining queue.
During a batch, receipt and socket updates accumulate without triggering repeated
full-library refreshes; one reconciliation runs when the batch ends or pauses. Every committed group retains its own receipt and journal.

Merge uses exactly the selected records and keeps the target metadata and default
file. Differences in contents, language, series, contributor credits or source
metadata locks do not require another confirmation when work identity is valid.
Distinct files remain attached as alternatives; byte-identical copies use recoverable
quarantine. Copies still referenced by other records stay in place. Matching titles
elsewhere do not silently expand a direct merge. The selected default file remains
preferred even if an attached file is older or the library format priority differs.
If selected records reference the same physical path and one stored fingerprint
matches the verified file, merging can reconcile stale fingerprints on the other
references. The original values and repairs are archived in the receipt. Preview
remains read-only. A matching fingerprint at a different path is insufficient;
if all references disagree with the physical file, merging stays blocked.
**Recheck files and merge** retries that group from the list without a full scan.

Actual reading-data conflicts, identity disagreements, unverifiable files and
unsupported device/proposal data still block the merge. Direct and reviewed merging
share transaction, file verification, quarantine, rollback, and receipt logic.
Completed groups are removed from the existing review list without rescanning it;
remaining groups, selections, and tab/page state stay available. **Review next group**
continues through that list. Catalogue pagination uses the remaining row offset so
local removals do not skip the next candidate. Explicit scanning refreshes the snapshot.

ISBN matching normalizes separators and checks ISBN-10/13 check digits. Invalid or
truncated publisher prefixes cannot create a group. ISBN matches also require
normalized author overlap, so a copied ISBN cannot combine different authors.
The duplicate list can expand **Compare details** for larger covers and identifiers,
or open a provider-aware **Refresh metadata** fetch for that group. ISBN and
provider-ID matches also require the same normalized full title, so a copied
identifier cannot combine different named volumes. Provider-ID matches also reject
conflicting credited authors, and title-author matching ignores title-echo credits
and requires author lists to substantially agree. This prevents a generic franchise
credit or one anthology contributor from joining unrelated books. File imports normalize valid ISBNs before storage instead
of truncating hyphenated strings to the database column length. Existing invalid
legacy values remain available for review and are ignored as matching evidence.

Connected shared paths and exact normalized title/author candidates are reviewed
together, including matching records outside the older detector's original group.
The expanded members are shown before confirmation. One operation can collapse
shared references, combine distinct formats, and reconcile byte-identical copies at
different paths. Each retained file stays in place. Different bytes, including
different PDF editions, are retained as separate files; format labels are never
used as proof of identical content. Full SHA-256 and current native fingerprints
are checked for every physical file. The selected record keeps its metadata;
complete original metadata and compatible reading data are archived in a receipt.

Inspection blocks missing/unreadable files, symbolic paths, folder books or
attachments, incompatible identities, conflicting user progress/preferences,
source metadata proposals, device snapshots/state, unsupported relationships,
and quarantine paths still referenced outside the selected library. Groups are
limited to 2–20 book records, 40 file records, 512 MiB per file, and 1 GiB of content
per preview; scans are limited to 200,000 library file records. Multiple library
roots need a separate move plan. Identical shelf memberships are combined; other
conflicting reading data is never silently overwritten.

Separate byte-identical copies are atomically renamed into
`<library-root>/.grimmory-quarantine/<receipt-id>/<file-id>.quarantined` on the same
filesystem. The `.ignore` marker and non-book extension prevent reimport. A durable
journal commits before moves; rollback restores originals without overwriting any
new files. Recovery after restart determines whether to restore copies or retain
them in quarantine by checking the committed merge receipt. Unresolved recovery
keeps the bytes and journal for review. Receipts remain available under **Recent
catalogue merges**, including quarantine status, expiry, and downloadable copies.
Downloading a copy recovers its bytes; automatic undo of the catalogue merge is
not included.

Quarantine retention defaults to **30 days**. Set
`APP_CATALOGUE_QUARANTINE_RETENTION_DAYS` in the Compose environment to change the
retention of new copies; `0` disables automatic purging. Cleanup runs at startup
and daily at 03:20 in the application's timezone, with at most 100 copies per run.
It permanently removes an expired copy only when both its checksum and the
currently registered retained file's path/checksum still match. Missing, changed,
or unregistered keepers and altered backups retain their quarantine copy for
review. Audit receipts and recovery journals are retained after purging. Unknown
files are never purged by this task.

V150 introduced the audit table and four legacy viewer-preference foreign keys.
V151 adds a merge/maintenance lock and the durable quarantine journal. Back up the
database and library before upgrading. Normal deletion and the separate format
attachment endpoint continue to reject unsafe shared-file selections.

Focused tests cover mixed-format merges, identical/different copies, expanded
membership, stale previews, reading-data conflicts, rollback, restart recovery,
and retention safety. Validation also includes frontend checks, the production
build, and an isolated MariaDB application workflow. Live verification only scans
and previews records; it does not merge or quarantine library books.

## Fresh-clone deployment

From the repository root:

```sh
git clone https://github.com/digitalwm/grimmory-spinnoff.git
cd grimmory-spinnoff
cp deploy/spinnoff/.env.example .env
# Edit .env: replace credential placeholders, model settings, IDs, and storage paths.
mkdir -p data mariadb/config books bookdrop sources/epub sources/epub_clean sources/epub-managed/managed-library
cp deploy/spinnoff/mariadb/custom.cnf mariadb/config/custom.cnf
docker compose --project-directory . -f deploy/spinnoff/docker-compose.yml config --quiet
docker compose --project-directory . -f deploy/spinnoff/docker-compose.yml up -d --build mariadb grimmory
```

The environment template sets `GRIMMORY_SOURCE=.` for this checkout layout. Grimmory
is served on port 6060. Grimmory Importer listens privately on port 8090. Create the administrator and library first, then enroll the importer as described below. The importer writes
to its configured BookDrop and source-library mounts when import or consolidation
operations are requested; select those paths deliberately.

The Compose file preserves the existing `10.5.0.48/29` network and fixed addresses.
Adapt these if deploying alongside another instance. Application and MariaDB data
persist under the Compose project directory. Database credentials in `.env` must
match an existing database when reusing its persistent storage.

`custom.cnf` sets the InnoDB buffer pool to 1 GiB. The tracked file is the deployment
source; copy it to `mariadb/config/custom.cnf` when provisioning or updating the
MariaDB configuration. Inspect live server variables after applying a change.

## Authentication and importer enrollment

Build both services from `main`. This branch includes the selected-page **Retry metadata lookup** action before **Import Metadata**, provider cooldowns, Open Library fallback, conflict review and server-side OIDC discovery. Keep the BookDrop component, service, localizations and backend from the same commit. Check the retry handler and run the BookDrop tests when updating the web bundle.

Configure native OIDC with authorization code and S256 PKCE. Verify a fresh login as the existing administrator before enabling OIDC-only mode. In this fork that mode closes password and remote-header login even for administrators. The server discovers the configured issuer and returns the verified HTTPS authorization endpoint with one-time state. A browser on split DNS can navigate there without making a discovery fetch into the LAN.

Back up the database and settings before enrollment. Use the actual library ID. The following fresh-install example uses library 1 and the default key file. The helper creates the key exclusively, refuses to print to a terminal and sends only the verifier and enrollment SQL through the pipe.

```bash
set -eo pipefail
sudo install -d -m 0700 /etc/core-grimmory
compose=(sudo docker compose --project-directory . -f deploy/spinnoff/docker-compose.yml)
sudo python3 -IB deploy/spinnoff/importer-key.py --library 1 --file /etc/core-grimmory/importer.key |
  "${compose[@]}" exec -T mariadb sh -c 'export MYSQL_PWD="$MYSQL_PASSWORD"; exec mariadb --skip-reconnect -u"$MYSQL_USER" "$MYSQL_DATABASE"'
"${compose[@]}" up -d --build --no-deps grimmory-importer
```

The importer receives the raw key through a read-only Compose secret. Remove the former admin username and password from the deployment environment. Keep the key and backups private. The service identity has a non-password verifier and no OIDC mapping. It can read the book list and details, edit metadata, request metadata refreshes for selected books and delete selected books. The API filter checks the key and direct peer address and rejects other routes. Keep `GRIMMORY_IMPORTER_PEER` aligned with the importer's fixed address. No user JWT or refresh token is issued. Treat both Docker bridges as privileged. The internal HTTP connection carries the key and the importer can delete books.

### Grimmory Importer web access

Leave host port 8090 unpublished. Without a trusted gateway address and owner username the web interface denies every request. Connect a TLS reverse proxy and the importer to a dedicated isolated bridge with fixed addresses. Configure both settings on the importer.

- Set `GRIMMORY_GATEWAY_PEER` to the gateway socket address on that bridge and `GRIMMORY_GATEWAY_USER` to the exact authorized username. Require SSO and MFA on every UI and API route. The proxy must discard client identity headers, replace `X-Importer-User` with the verified username, strip authorization, cookies and `X-Library-Tools-Key`, reject cross-origin writes, serve `/sso-logout` and deny `/api/internal/`.
- Set `GRIMMORY_SERVER_PEER` to the Grimmory application's private address. On the original project network it may only POST to `/api/internal/library-tools/identity-assessment` with the shared Library Tools key. That credential is separate from the importer secret mounted above.
- Keep the Calibre tools in the image. Metadata editing and document conversion still use them. Watchtower ignores this local build. Build and verify the importer and application together after integration changes.

For an upgrade from the original dedicated importer, back up first, check for active repairs and imports and stop the old worker. Run [rename-importer.sql](deploy/spinnoff/rename-importer.sql) once with the same batch client used above instead of creating another user. It retains the account ID, verifier digest, permissions and library mapping. Rename any source link and project overrides, preserve the existing configuration volume and data binds, update any per-container egress allowlist and remove direct LAN access. Deploy the two matching images. Verify signed-out redirects, owner access, missing-key rejection and a read-only catalog request before retiring the stopped container.

An existing host should preserve its local Compose overrides, volume mappings and secret path. Verify the login, read-only importer list and detail requests, and BookDrop button order after deployment. Exercise writes on disposable data only. Keep the previous image pair and matching configuration for recovery.

OpenAI Codex integrated the BookDrop branches, authored the OIDC and importer changes and tests, and updated the deployment guidance.

## Existing host layout

The existing host remains `/docker-sites/grimmory` as the Compose project directory,
with this repository at `/docker-sites/grimmory/grimmory`:

- `docker-compose.yml` links to `grimmory/deploy/spinnoff/docker-compose.yml`.
- `grimmory-importer` links to the canonical `grimmory/grimmory-importer` source.
- `.env`, `data/`, `mariadb/config/databases/`, logs, books, import state, and private
  diagnostic receipts remain local and are not part of the repository.
- The installed MariaDB configuration is under `mariadb/config/custom.cnf` and
  matches the tracked deployment configuration.

Compose uses `./grimmory` as the default source directory when `GRIMMORY_SOURCE` is
unset, preserving this host's layout. It uses the original `/data/...` mount paths
unless the optional storage-path variables are set. Run `docker compose` from the
outer directory as before. Repository migration does not restart containers.

## Git remotes and upstream integration

For a fresh clone, configure the original project as a fetch-only source:

```sh
git remote add upstream https://github.com/grimmory-tools/grimmory.git
git remote set-url --push upstream no_push://upstream-read-only
git config remote.pushDefault origin
git config push.default simple
git config branch.main.pushRemote origin
```

The original upstream baseline incorporated in the local tree is
`e73af1361` through merge commit `f460b9944d42bec6e183b3d417e7fefc4f510622`.
The earlier local BookDrop commit `56a7ada90` is retained in the history.

Periodically review upstream explicitly; there is no scheduled fetch, automatic
merge, deployment, or upstream pull request:

```sh
git fetch upstream --prune
git log --oneline main..upstream/develop
git diff --stat main...upstream/develop
git switch -c integrate/upstream-YYYY-MM-DD main
# Choose one approach after reviewing the changes:
# git merge --no-ff upstream/develop
# git cherry-pick <selected-commit>...
```

Resolve conflicts while preserving local behavior. For selected cherry-picks, retain
provenance with `git cherry-pick -x`. Run the relevant regression tests and production
build before merging the integration branch into `main`, then push to `origin`.
Check BookDrop selection/progress, per-file transactions and file preservation,
monitor suppression, metadata identity validation, sidebar counts and permission
scopes, and database migrations when upstream changes touch these areas.

## Automation and validation

CI validation and CodeQL include `main`. Inherited stable release, nightly publishing,
and preview-image workflows are gated off for this repository unless the repository
variable `ENABLE_RELEASE_AUTOMATION` is explicitly set to `true`. Preview images use
this repository's registry namespace. Configure and review release credentials,
version tags, registry settings, and notification integrations before enabling release
workflows. Inherited dependency update configuration is retained; dependency changes
still require review.

The initial imported state passed the production build, 97 focused backend metadata,
parser, and BookDrop tests, and the earlier sidebar checks (17 frontend tests and
7 backend count/concurrency tests). Live verification confirmed a healthy deployment,
matching entity counts, and preservation of both affected EPUB files while clearing
two incorrect pending metadata proposals. Repository migration additionally passed the VersionService checks (15 tests),
Python compilation, workflow YAML validation, and Compose equivalence/template checks.
These are scoped checks, not a claim that
the entire upstream test suite or every importer workflow has been exercised.

OpenAI Codex assisted with implementation, investigation, tests, deployment checks,
and repository setup for these local changes. Original upstream commits retain their
own attribution and history. See `AI_POLICY.md` for the retained contribution policy.


## Library tools: duplicate identity assessment

The duplicate list can ask the configured language model to compare between two
and six selected PDF/EPUB records. Grimmory's admin-only API selects their primary
files and sends current catalogue details plus up to ten opening PDF pages or EPUB
spine sections to the Grimmory Importer over the private Compose network. The
importer calls the configured OpenAI-compatible model endpoint and returns suggested
identities with page/section excerpts. It never writes metadata or merges records.
The internal endpoint uses a private service key; the model key stays in the
importer, outside the browser.
