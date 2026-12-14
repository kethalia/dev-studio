# Dev Studio roadmap

## Now — quality of the existing app

1. Walk every screen with representative local projects, accounts, installs and configuration history. Include keyboard use, busy and failed operations, empty libraries, narrow windows and long text. Fix shared layout and interaction problems first.
2. Repeat each task with the changes in place. Check the content and consequences of actions, especially deletion, updates, configuration restore and sharing code. Verify all six palettes, both appearances and reduced motion.
3. Validate on a managed Apple silicon Mac. Check first launch, system dialogs, work CLI identity, credentials, permissions, real package managers and restart behavior. Track any remaining issues before expanding Knowledge.

## Next — Knowledge, after the usability review

- **Phase 2 pilot validation.** Test the [SQLite migration](README.md#storage-and-pilot-migration) on approved copies of real libraries. Compare the original JSON checksums, scanned and documented revisions, saved questions and per-commit impacts after a restart. Check long histories on a managed Mac. Have pilot engineers verify citations and judge the usefulness of the versioned architecture, data flow and engineering health reports.
- **Cross-repository dependencies.** Connect package, service and API consumers to their providers. Show evidence, pinned revisions and uncertainty on every link. Support a searchable table and a graph with upstream and downstream impact.
- **Architecture diagrams.** Start with module boundaries, request sequences and data schemas. Link nodes to cited source and provide a keyboard-accessible text view. Consider a 3D view only if it makes an actual navigation task easier.
- **Historical analysis automation.** Plan a resumable chronological queue with explicit scope, estimated cost, pause, cancellation and retry. Record documentation impact or no change per revision. Handle merges and rewrites without silently advancing the guide. Keep organization approval and source preview in control of the user.

## Distribution

Provision the Ed25519 release keys and test an approved initial install, verified upgrades, failed verification and rollback. Keep Developer ID signing and notarization optional. Confirm managed-device policy with IT.
