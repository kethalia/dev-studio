# Dev Studio

Dev Studio is a local-first workstation dashboard for Apple-silicon Macs.

See the [roadmap](ROADMAP.md) for quality checks and planned Knowledge work.

## Run locally

Install Node.js 24 and Git, then run `npm ci` and `npm start` from the workspace root. Run `npm test` to exercise Git workflows against disposable repositories and check Knowledge migrations, shell edits, nvm arguments and release feeds. The shell tests require zsh.

Run `npm run test:ui` with Google Chrome installed, or set `CHROMIUM_PATH` to a Chromium executable. Playwright exercises the built renderer with synthetic local data at standard and narrow window sizes. It blocks external requests and substitutes the desktop API, so these checks cannot change your software, repositories or shell settings.

`npm run package:mac` builds an ARM64 app bundle in `dist/Dev Studio-darwin-arm64`. On macOS this command ad hoc signs and verifies the local development build using the system codesign tool. It uses no Apple developer account or certificate. A cross-build from Linux skips this signing step.

## Desktop features

- **Projects** groups local Git repositories by what needs attention. Use a GitHub, GitLab, or other Git clone link, check for changes, or download updates. Use **Select projects** for bulk downloads. In selection mode, actions apply only to checked folders, including those hidden by search. Clearing the selection disables both bulk actions. Outside selection mode, online checks apply to the shown projects. Review the folder list before downloading. Use **Settings → Project folders** to scan multiple folders and choose the default for new clones. Dev Studio starts with `~/Projects`. New clones preserve the GitLab namespace inside the folder selected in the clone dialog. Downloads fast-forward clean tracking branches and report why other projects were skipped. Local status checks run once a minute while the app window is visible. Change the interval in **Settings → Project folders → Local status checks**.
- **Remote repositories** load when you open the GitHub or GitLab tab. Search checks names, namespaces and descriptions. Both tabs look beyond the first page automatically and show matches as they arrive. Choose **Load more repositories** to see more results. If a page fails, **Retry** keeps the pages you already loaded. Dev Studio caches lists in memory for five minutes. **Refresh** starts again with the first page.
  - **GitLab** uses the default host and Git protocol from your `glab` login. Search runs on GitLab and includes only projects you belong to. In **Settings → Project folders → GitLab groups**, enter comma-separated paths such as `git.example.org/team` to include a group and its subgroups. Each host has its own filter. Clear the field to remove all filters.
  - **GitHub** lists repositories available to your signed-in GitHub CLI account. Install `gh` and run `gh auth login --hostname github.com` to connect. In **Settings → Project folders → GitHub organizations**, enter comma-separated organization names to show only their repositories. Clear the field to include personal repositories and other organizations again. Dev Studio searches your affiliated repositories one page at a time and reuses cached pages. A search with few matches can take longer on a large account.
- **Project storage** measures allocated space per checkout and shows the free space on the default clone drive. **Storage details** estimates the extra space for repositories you have not cloned using loaded catalog pages outside search. Estimates exclude unknown sizes. Dev Studio requests a GitLab size only when you open its clone dialog. You can still clone if GitLab withholds the size. Working files and local build artifacts can make clones larger.
- Turn on **Notify me** for individual projects. Dev Studio checks them every three minutes while it runs, including from the macOS menu bar.
- **Tools** shows locally installed tools and update availability. **Apps** covers VS Code and iTerm2. The version picker shows Homebrew upgrades and version-specific publisher releases when available.
- **Software actions** let you manage versions, apply available updates, and confirm removal through the **More actions** menu for supported installations. App bundles installed outside Homebrew move to Trash.
- **Node.js** lists published Apple-silicon releases by major, minor, and patch. Install versions through nvm and choose the default for new terminals. Version shortcuts are under the advanced controls.
- **Terminal setup** previews Oh My Zsh themes and offers a multi-select for plugins with links to their documentation. Use the advanced file preview for custom config. Dev Studio validates syntax, checks for external edits, and saves the previous file in **Terminal setup → History**. Use **Compare** to inspect a snapshot alongside the current file. Restoring a version saves a copy of the current file. Tool commands share a cached shell environment, which refreshes after Dev Studio changes your shell settings or nvm versions.
- **Updates** brings together remote project changes, tracked tool and app releases, and Dev Studio updates. Software checks run shortly after startup and then every six hours. New software updates generate macOS notifications when the OS permits them.

## Appearance

Open **Settings → Appearance** to select a theme and a color palette. The theme can follow macOS or be set to Light or Dark. All six palettes work with either theme, and Dev Studio remembers the two choices independently.

### Daybook interface

Ember provides the warm paper and terracotta colors. Daybook uses your saved palette and theme. Project tasks are grouped by readiness. The storage illustration collapses to a compact summary at smaller widths. The app uses the native macOS window frame.

Motion preserves context when moving between views. Buttons respond in 100 ms. Tooltips appear on focus or after a 380 ms hover delay, with a 120 ms fade also used for status feedback. Navigation and tab indicators move over 180 ms, disclosures expand over 190 ms, and dialog sheets slide over 200 ms. Movement eases out with `cubic-bezier(.22, .75, .22, 1)`. Reduce Motion removes animations and transitions while retaining visible selection and feedback.

## Changing versions

Open **Versions** in Tools or Apps and select a published release. Dev Studio selects the installer from the detected setup:

- In Tools, nvm-managed Node.js changes also set the default for new terminals. For a side-by-side installation, use the inline **Install** action in Node.js. npm-managed tools use npm. Corepack-managed Yarn changes its default release and still respects versions pinned by individual projects.
- Homebrew tools can upgrade directly or install an exact historical formula into a local versions tap. Dev Studio keeps the previous keg and checks which version a new terminal actually runs. Older formulas can require compilation, depend on Homebrew history, or be unavailable on current macOS.
- Standard standalone nvm and Bun installations are changed in place. Bun requires an Apple-silicon release archive with a publisher checksum.
- VS Code and iTerm2 use the publishers’ macOS archives. The app checks the selected version, Apple-silicon support, and publisher signature before installation. Quit the target app before making the change. Dev Studio saves the previous bundle beside the install in a hidden backup folder. Homebrew’s cask receipt and each app’s automatic update preferences keep their existing settings.

System binaries remain managed by macOS. A Homebrew alternative can take effect in your terminal if its path has priority. Custom installers and unwritable app directories can require manual changes.

## Oh My Zsh catalog

Terminal setup uses the bundled theme and plugin catalog from the [official Oh My Zsh repository](https://github.com/ohmyzsh/ohmyzsh/tree/8e3f188f0163b652e8c899bc47aae5ba66cfce45) and the official [themes](https://github.com/ohmyzsh/ohmyzsh/wiki/Themes) and [plugins](https://github.com/ohmyzsh/ohmyzsh/wiki/Plugins) wiki pages. Theme screenshots load from the official gallery when available. Your font, color scheme, and terminal settings can change how a prompt appears.

## Knowledge

**Knowledge** reads repositories on this Mac. Add a project folder in Settings or clone an approved GitHub or GitLab repository under Projects. Choose **Scan project** or **Scan all locally**. When you filter the library, **Scan matches** scans only the listed projects. These actions read the current local branch from Git without sending source to an AI provider. Pull upstream changes in Projects if needed. Local status checks flag changed checkouts. New scans and analysis are user initiated.

Choose **Create guide** to preview a request. The app samples committed files only. It excludes symlinks, hidden paths, known generated paths, unsupported file types and files larger than 200,000 bytes. It masks common secret patterns. This cannot identify all confidential data. Use **Choose source files**, then **Update preview** and **Read the full request** before sharing. Only select a client and project authorized by your organization.

- **Claude Code** and **Codex** use the signed-in command-line clients found on the Mac. The app checks CLI status and does not ask for an API key. Check that the CLI’s active account, workspace and billing are appropriate. Desktop and CLI sessions can differ. The app cannot guarantee an organization for you.
- **Copy to chat** works without either CLI. Copy the reviewed request to an approved work chat. Paste the complete JSON reply into Dev Studio and choose **Save reply**. Company clipboard and chat policies apply. Clear the clipboard afterward if needed.
- **Ask** prepares a question about the current revision. Choose relevant samples. A saved answer never advances the guide checkpoint. The latest 20 answers are kept for each project branch.
- **Reports** offers **Architecture**, **Data flow** and **Engineering health**. Select a type and choose **Create report** to review its source samples. Each type saves its latest report separately. Refreshing a report uses the scanned revision and leaves the guide checkpoint unchanged. The preview and saved result show the analysis type and version.
- **Packages** shows direct runtime and peer dependencies from up to 30 JavaScript package manifests and links matching package names to scanned projects. Name matches do not establish the version actually deployed.
- **History** shows first-parent commits and saved analyses. A first guide covers the current revision. After a new scan, **Review changes** covers up to 12 subsequent commits in order. A merge represents the delta against its first parent. Repeat reviews to catch up. A rewritten or unavailable baseline triggers a fresh guide. There is no automatic AI backfill of earlier history.

For an architecture review, check that the preview includes the entry point, the code that handles a request, and the code that reads or writes data. The automatic sample can miss these files. Open a citation to compare the explanation with the committed source. When reviews are pending, the guide can describe an older revision than the latest scan. **Ask** uses the scanned revision.

The first sample uses up to 14 files. Manual selection supports up to 24 with a shared 54,000-character source budget. Lines and patches may be shortened. Incremental requests include commit subjects, changed paths, abbreviated patches and a summary of the last guide. See `packages/knowledge/report.cjs` for the versioned prompt and response contract. Each response must match the pinned revision, cite paths and line numbers from the samples and account for each supplied commit. Location validation does not establish the truth of an AI claim. Check the clickable citations and validate performance hypotheses against runtime measurements.

CLI runs receive the preview on standard input in a temporary working directory. Claude Code runs in print mode with built-in tools disabled, strict MCP configuration and no session persistence. Codex uses ephemeral, read-only execution with shell, unified execution, Apps and web search disabled. Client configuration and company policies still apply. Dev Studio never requires an organization API token of its own. Provider processing, client logging, external integrations, usage charges and retention follow your workspace settings. Stopping a request cannot recall information already submitted.

### Storage and pilot migration

Dev Studio stores Knowledge in `knowledge/library.sqlite` under the app’s user data directory. It identifies each project by checkout path, branch and remote. The database holds private project information. Keep it on an approved device.

The first time Knowledge reads a matching pilot JSON file, it imports that project in a transaction. The original file stays unchanged. If import fails, check the file and its permissions, then choose **Retry scan**. Other projects remain available. Once imported, new work goes only to SQLite. Opening an older app version shows the original pilot data and cannot recover work saved only in SQLite.

**History** shows 40 commits or analyses at a time. Choose **Earlier commits** or **Earlier analyses** to load more. The analysis log retains the report type, version, revision and summary. Each reviewed commit keeps its documentation impact. **Ask** has its own history.

**Clear saved knowledge** removes the current branch’s SQLite record, reports, questions and analysis history. Dev Studio remembers the cleared project so it will not import the pilot file again. The original JSON still contains private data. Other branches, the project checkout and provider-side history stay unchanged.

## In-app updates

Releases through v0.8.11 have no pinned update key. Until the key pair is configured, the workflow continues to publish manual downloads with a SHA-256 checksum. It stops if only one key is configured or the previous feed was signed and the key is missing. Install the first keyed release through an approved channel to enable in-app installation of subsequent signed updates.

Dev Studio can publish updates without an Apple Developer membership. The free build uses local ad hoc Mac code signing and a separate Ed25519 signature from the Dev Studio publisher. Apple does not notarize this build. Gatekeeper or company policy can still prevent installation or launch.

Install the first release containing the trusted public key from an approved source. Older builds cannot learn that key from the network. On a work Mac, ask IT to approve the initial installation and decide whether to allow self-updates. Use a user-owned, writable app installation on a volume that supports atomic directory exchanges. The updater does not elevate privileges.

**Updates → Dev Studio** checks the [GitHub feed](https://github.com/kethalia/dev-studio/releases/latest/download/release.json) at startup and every six hours. **Check now** also checks your projects and other software. A saved custom feed or explicit opt-out takes precedence. Choose **Release feed → Turn off checks** to disable automatic app checks.

1. Choose **Download update**. Dev Studio verifies the release signature and the ZIP checksum, then checks the app identifier, code signature, version, architecture and embedded public key.
2. Finish any project or software changes and save your Terminal edits. Choose **Restart to update** to confirm. On free builds, quitting normally discards the staged download. Closing the window alone keeps the menu bar app running.
3. The free installer waits for an orderly quit, checks both code hashes again and atomically exchanges the bundles. macOS launches the new version. If launch is refused, the helper attempts to swap back and reopen the previous copy. After a successful launch it sends the old copy to Trash. A crash after launch may require manual recovery.

### Release configuration

Generate one key pair on a trusted machine with Node.js. From the project root, run the following command once.

```bash
npm run updates:keygen -- "$HOME/.dev-studio-release-keys"
```

The command creates a new private directory outside the project. It refuses to overwrite an existing directory. Back up the pair securely. In **GitHub → Settings → Secrets and variables → Actions**, set the following values from these files.

| GitHub setting | File | Purpose |
| --- | --- | --- |
| Repository variable `DEV_STUDIO_UPDATE_PUBLIC_KEY` | `public.txt` | Base64 SPKI public key embedded in every release |
| Repository secret `DEV_STUDIO_UPDATE_PRIVATE_KEY` | `private.txt` | Base64 PKCS#8 private key used only by the release signing step |

Keep the private key out of the repository, logs, app, artifacts and chat. Protect the release branch and restrict changes to workflows. Keep the same pair across releases. Replacing the pair without an approved migration breaks updates for installed copies. If the private key is compromised, stop publishing, revoke access and distribute a trusted replacement through an independent channel.

With those two values configured, the main-branch release workflow defaults to the free build. It compiles the helper on a Mac, signs the bundle locally, verifies the final ZIP, generates the checksum and signs the manifest. Publication stops if the signing key does not match the key embedded in the extracted ZIP. The release includes the ZIP, a SHA-256 sidecar and `release.json`. The app uses the authenticated digest in the manifest.

The minimum stable version comes from `package.json`. The workflow increments the highest patch when needed and reuses the tag on a rerun of the same commit. For a local Mac build with the free installer, set `DEV_STUDIO_UPDATE_PUBLIC_KEY` to the contents of `public.txt` before running `npm run package:mac`. Unkeyed development packages have no trusted installation path.

### Optional Developer ID signing

Set the repository variable `DEV_STUDIO_DEVELOPER_ID` to `true` only when these additional GitHub Actions secrets are configured.

| Secret | Value |
| --- | --- |
| `MAC_CERTIFICATE_P12_BASE64` | Base64-encoded password-protected Developer ID Application certificate and private key export |
| `MAC_CERTIFICATE_PASSWORD` | Password for the PKCS#12 export |
| `APPLE_TEAM_ID` | Ten-character team ID matching the certificate |
| `APPLE_ID` | Apple account with access to notarization |
| `APPLE_APP_SPECIFIC_PASSWORD` | App-specific password for that account |

This mode retains Ed25519 signing. It imports the Apple identity into a temporary keychain, signs the hardened app, notarizes it and validates the stapled ticket and Gatekeeper assessment. A signing or notarization failure stops the release. Free copies can move to a Developer ID build using the same Ed25519 key. Once installed, a Developer ID build accepts only verified releases from the same Apple team. Switching back to a free build requires an explicit new installation.

Developer ID builds use Electron’s Squirrel.Mac updater. A temporary loopback endpoint serves the verified ZIP. After staging, restart from Updates or quit normally to install.

### Managed deployment and custom feeds

IT can enforce the Boolean preference `DisableSelfUpdates` set to true in the `com.kethalia.devstudio` domain before deployment. This disables Dev Studio feed checks, feed editing and in-app updates. Project and software checks are separate. A previously staged Squirrel.Mac update may apply at quit, so configure policy before staging.

A custom HTTPS feed must be signed with the same trusted key. A mirror can serve an unchanged manifest. A different archive URL requires a new signature. The signed payload is the UTF-8 output of `JSON.stringify(["com.kethalia.devstudio/darwin-arm64/v1", version, downloadUrl, sha256])` using the stable numeric version string, canonical HTTPS URL and lowercase hexadecimal SHA-256. The JSON manifest carries `version`, `downloadUrl`, `sha256` and a base64 `signature`. See `scripts/sign-release.cjs`. Unsigned feeds cannot authorize an install. The client allows up to five HTTPS redirects, a 64 KB feed and a 384 MB archive.

### Apple silicon acceptance checks

Run `npm test` on macOS to exercise signature validation, an atomic exchange and recovery using disposable bundles. Pilot two consecutive releases signed by the same Ed25519 key. Confirm the first launch, update progress, normal quit, restart confirmation, recovery on launch refusal and version after relaunch. Check project folders, Terminal configuration, CLI sign-ins and appearance. Verify a damaged ZIP fails, a read-only installation stays unchanged, and your MDM policy permits the intended deployment. Test the transition to Developer ID separately before enabling it.

## Roadmap

Verify Git credential handling, notifications, and first launch on Apple silicon.

After v1, add repo-scoped terminal sessions and explore Claude Code and Codex integration. Evaluate copying or adapting selected MIT-licensed T3 Code features for sessions, worktrees, progress, and diff review. Preserve upstream license and copyright notices for copied code. Keep the PWA deferred.

## Interface components

Dev Studio uses [Base UI](https://base-ui.com/) components with React throughout the desktop interface. The Daybook navigation, button styles, and searchable version picker take inspiration from the [T3 Code component library](https://github.com/pingdotgg/t3code/tree/main/apps/web/src/components/ui). Running or packaging the desktop app builds the renderer bundle automatically.

The interface uses [Lucide](https://lucide.dev/) React icons. The macOS menu bar uses PNGs rasterized from the official Lucide SVG. Run the following to refresh that SVG from the pinned package.

```bash
npm run sync:icons
```

Add the `-- --tray` option to also refresh the menu bar PNGs with Inkscape installed.
